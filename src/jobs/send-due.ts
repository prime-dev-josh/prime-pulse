/**
 * Due-mail job for the next team to schedule.
 *
 * Dry-run (default): print how many notes are due. Nothing is queued.
 *   npm run send-due
 *
 * Publish: queue each due note on Service Bus, then record SendSkip.
 *   npm run send-due -- --publish
 *
 * Run every 15 minutes (or more often) where this process can reach Azure SQL
 * and Service Bus. Employee day-of notes use a unique organic ET time between
 * sendAt and sendAt+2h (never on :00, :15, :30, or :45). Other kinds send at
 * sendAt. SendSkip must not already have a row for that recipient/day.
 * The App Service web app is not the scheduler.
 */
import { existsSync, readFileSync } from "node:fs";
import { buildDueMessages } from "#/lib/sendDue";
import { publishTrackedEmails } from "#/server/emailTracking";
import {
	listEmployees,
	listSentKeys,
	listTemplates,
	recordSendSkip,
} from "#/server/primepulse";

loadEnvFile();

const publish = process.argv.includes("--publish");

const templates = await listTemplates();
const employees = await listEmployees();
const sent = await listSentKeys();
const plan = buildDueMessages({
	templates,
	employees,
	sent,
	origin: process.env.PUBLIC_APP_ORIGIN?.trim() || "",
	ceoEmail: process.env.PRIME_CEO_EMAIL,
});

const due: Record<string, number> = {};
for (const message of plan.messages) {
	due[message.kind] = (due[message.kind] ?? 0) + 1;
}

if (!publish) {
	console.log(
		JSON.stringify(
			{
				mode: "dry-run",
				today: plan.today,
				timeEt: plan.time,
				due,
				total: plan.messages.length,
				alreadySent: plan.alreadySent,
				skippedEmpty: plan.skippedEmpty,
				skippedNoRecipient: plan.skippedNoRecipient,
			},
			null,
			2,
		),
	);
	process.exit(0);
}

const failed: string[] = [];
for (const message of plan.messages) {
	const label = `${message.templateName} ${message.skip.associateOID} ${message.skip.milestoneDate}`;
	try {
		await publishTrackedEmails({
			subject: message.email.Subject,
			html: message.email.Body,
			recipients: message.email.Recipients,
			cc: message.email.CcRecipients,
			templateId: message.skip.templateId,
			associateOID: message.skip.associateOID,
			people: employees,
		});
		await recordSendSkip(message.skip);
		const when =
			message.organicSendAt != null ? ` @ ${message.organicSendAt} ET` : "";
		console.log(`queued ${message.kind} ${label}${when}`);
	} catch (error) {
		const reason = error instanceof Error ? error.message : "send failed";
		failed.push(`${label}: ${reason}`);
		console.error(`failed ${label}: ${reason}`);
	}
}

console.log(
	JSON.stringify(
		{
			mode: "publish",
			today: plan.today,
			timeEt: plan.time,
			queued: plan.messages.length - failed.length,
			failed: failed.length,
		},
		null,
		2,
	),
);
process.exit(failed.length ? 1 : 0);

function loadEnvFile() {
	if (!existsSync(".env")) return;
	for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const eq = trimmed.indexOf("=");
		if (eq < 1) continue;
		const key = trimmed.slice(0, eq).trim();
		let value = trimmed.slice(eq + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		if (process.env[key] == null) process.env[key] = value;
	}
}
