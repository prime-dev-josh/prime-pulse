/**
 * Immediate digest job. Ignores send time and days before month.
 *
 * Dry-run (default): print how many notes would queue. Nothing is queued.
 *   npm run send-now-summary
 *
 * Publish: queue each note on Service Bus, then record SendSkip.
 *   npm run publish-send-now
 *
 * Only Manager, BL Leader, Location, and CEO digests are included.
 * Employee day-of notes and the weekly new-hire digest are skipped.
 * Paused templates stay off. SendSkip still blocks a recipient/day that
 * was already queued. Digests use the current month. Empty lists are
 * not queued.
 */
import { existsSync, readFileSync } from "node:fs";
import { buildDueMessages } from "#/lib/sendDue";
import type { TemplateKind } from "#/lib/types";
import { publishTrackedEmails } from "#/server/emailTracking";
import {
	listEmployees,
	listSentKeys,
	listTemplates,
	recordSendSkip,
} from "#/server/primepulse";

const DIGEST_KINDS = new Set<TemplateKind>([
	"manager_monthly",
	"bll_monthly",
	"location_monthly",
	"ceo_anniversary",
	"ceo_bll_birthday",
]);

loadEnvFile();

const publish = process.argv.includes("--publish");

const templates = (await listTemplates()).filter((template) =>
	DIGEST_KINDS.has(template.kind),
);
const employees = await listEmployees();
const sent = await listSentKeys();
const plan = buildDueMessages({
	templates,
	employees,
	sent,
	origin: process.env.PUBLIC_APP_ORIGIN?.trim() || "",
	ceoEmail: process.env.PRIME_CEO_EMAIL,
	ignoreSchedule: true,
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
				ignoreSchedule: true,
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
			attachments: message.email.Attachments,
			templateId: message.skip.templateId,
			associateOID: message.skip.associateOID,
			people: employees,
		});
		await recordSendSkip(message.skip);
		console.log(`queued ${message.kind} ${label}`);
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
			ignoreSchedule: true,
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
