import { randomBytes } from "node:crypto";
import {
	instrumentEmailHtml,
	safeClickTarget,
	trackableClickTargets,
	trackingExpired,
	trackingOrigin,
	trackingToken,
} from "#/lib/email-tracking";
import type { EmployeeRow } from "#/lib/types";
import { sql, sqlPool } from "#/server/azureSql";
import { ensurePrimepulseSchema } from "#/server/primepulse";
import {
	publishEmail,
	type ServiceBusAttachment,
	type ServiceBusEmail,
} from "#/server/serviceBus";

export type TrackedSendInput = {
	subject: string;
	html: string;
	recipients: string[];
	cc: string[];
	attachments?: ServiceBusAttachment[];
	templateId: number | null;
	associateOID: string | null;
	people?: Array<Pick<EmployeeRow, "associateOID" | "displayName" | "email">>;
};

function uniqueEmails(values: string[]) {
	const emails: string[] = [];
	const seen = new Set<string>();
	for (const value of values) {
		const email = value.trim();
		const key = email.toLowerCase();
		if (!email || seen.has(key)) continue;
		seen.add(key);
		emails.push(email);
	}
	return emails;
}

function personFor(
	email: string,
	people: TrackedSendInput["people"],
	fallbackOid: string | null,
	onlyRecipient: boolean,
) {
	const match = people?.find(
		(person) => person.email?.trim().toLowerCase() === email.toLowerCase(),
	);
	return {
		associateOID: match?.associateOID || (onlyRecipient ? fallbackOid : null),
		recipientName: match?.displayName?.trim() || email,
	};
}

async function headerValue(name: string) {
	try {
		const { getRequestHeader } = await import("@tanstack/react-start/server");
		return getRequestHeader(name)?.split(",")[0]?.trim() ?? "";
	} catch {
		return "";
	}
}

/**
 * PUBLIC_APP_ORIGIN wins. A browser send with that unset still tracks against
 * the host that accepted the request, so a local test is not dropped.
 */
export async function resolveTrackingOrigin() {
	const configured = trackingOrigin();
	if (configured) return configured;
	const host =
		(await headerValue("x-forwarded-host")) || (await headerValue("host"));
	if (!host || /[\s/]/.test(host)) return "";
	const forwarded = await headerValue("x-forwarded-proto");
	const proto =
		forwarded ||
		(host.startsWith("localhost") || host.startsWith("127.0.0.1")
			? "http"
			: "https");
	if (proto !== "http" && proto !== "https") return "";
	return `${proto}://${host}`;
}

/**
 * One Service Bus message per To address so each person has their own pixel.
 * CC is copied onto each copy. Callers only pass multiple To addresses when CC is empty.
 * With no origin at all, the original message is published with no tracking row.
 */
export async function publishTrackedEmails(input: TrackedSendInput) {
	const recipients = uniqueEmails(input.recipients);
	const cc = uniqueEmails(input.cc);
	const origin = await resolveTrackingOrigin();
	if (!origin || recipients.length === 0) {
		await publishEmail({
			Subject: input.subject,
			Body: input.html,
			Recipients: recipients,
			CcRecipients: cc,
			...(input.attachments?.length ? { Attachments: input.attachments } : {}),
		});
		return;
	}
	await ensurePrimepulseSchema();
	const pool = await sqlPool();
	for (const recipient of recipients) {
		const token = randomBytes(32).toString("hex");
		const who = personFor(
			recipient,
			input.people,
			input.associateOID,
			recipients.length === 1,
		);
		const request = pool.request();
		request.input("token", sql.NVarChar(64), token);
		request.input("templateId", sql.Int, input.templateId);
		request.input("oid", sql.NVarChar(128), who.associateOID);
		request.input("email", sql.NVarChar(320), recipient);
		request.input("name", sql.NVarChar(200), who.recipientName);
		request.input("subject", sql.NVarChar(420), input.subject.slice(0, 420));
		const inserted = await request.query(`
			INSERT INTO [primepulse].[EmailSend]
				(token, templateId, associateOID, recipientEmail, recipientName, subject)
			OUTPUT INSERTED.id AS id
			VALUES (@token, @templateId, @oid, @email, @name, @subject)
		`);
		const sendId = Number(inserted.recordset?.[0]?.id ?? 0);
		try {
			if (sendId) await storeSendLinks(pool, sendId, input.html);
			const message: ServiceBusEmail = {
				Subject: input.subject,
				Body: instrumentEmailHtml(input.html, origin, token),
				Recipients: [recipient],
				CcRecipients: cc,
				...(input.attachments?.length
					? { Attachments: input.attachments }
					: {}),
			};
			await publishEmail(message);
		} catch (error) {
			if (sendId) {
				const cleanup = pool.request();
				cleanup.input("id", sql.Int, sendId);
				await cleanup
					.query(`DELETE FROM [primepulse].[EmailSend] WHERE id = @id`)
					.catch(() => undefined);
			}
			throw error;
		}
	}
}

async function storeSendLinks(
	pool: Awaited<ReturnType<typeof sqlPool>>,
	sendId: number,
	html: string,
) {
	for (const url of trackableClickTargets(html)) {
		const request = pool.request();
		request.input("sendId", sql.Int, sendId);
		request.input("url", sql.NVarChar(2000), url);
		await request.query(`
			INSERT INTO [primepulse].[EmailSendLink] (sendId, url)
			VALUES (@sendId, @url)
		`);
	}
}

async function sendForToken(token: string) {
	await ensurePrimepulseSchema();
	const pool = await sqlPool();
	const request = pool.request();
	request.input("token", sql.NVarChar(64), token);
	const result = await request.query(`
		SELECT id, queuedAt
		FROM [primepulse].[EmailSend]
		WHERE token = @token
	`);
	const row = result.recordset?.[0];
	const sendId = Number(row?.id ?? 0);
	if (!sendId) return null;
	return { sendId, expired: trackingExpired(row?.queuedAt) };
}

export async function recordEmailOpen(rawToken: string) {
	const token = trackingToken(rawToken);
	if (!token) return;
	try {
		const send = await sendForToken(token);
		if (!send || send.expired) return;
		const pool = await sqlPool();
		const request = pool.request();
		request.input("sendId", sql.Int, send.sendId);
		await request.query(`
			INSERT INTO [primepulse].[EmailEvent] (sendId, kind)
			VALUES (@sendId, N'open')
		`);
	} catch {
		/* A tracking miss must not break the image response. */
	}
}

/**
 * Returns the original address only when the token matches a send and the
 * URL was on that note. Sends queued before link storage still accept a
 * normalized http(s) target so already-delivered mail keeps working.
 * After the tracking TTL the reader still reaches that address, and the
 * click is not recorded.
 */
export async function resolveTrackedClick(
	rawToken: string,
	rawTarget: string | null,
) {
	const token = trackingToken(rawToken);
	const target = safeClickTarget(rawTarget);
	if (!token || !target) return null;
	const send = await sendForToken(token);
	if (!send) return null;
	const pool = await sqlPool();
	const links = pool.request();
	links.input("sendId", sql.Int, send.sendId);
	const stored = await links.query(`
		SELECT url
		FROM [primepulse].[EmailSendLink]
		WHERE sendId = @sendId
	`);
	const allowed = (stored.recordset ?? []).map((row) => String(row.url ?? ""));
	if (allowed.length > 0 && !allowed.includes(target)) return null;
	if (send.expired) return target;
	const event = pool.request();
	event.input("sendId", sql.Int, send.sendId);
	event.input("url", sql.NVarChar(2000), target);
	await event.query(`
		INSERT INTO [primepulse].[EmailEvent] (sendId, kind, url)
		VALUES (@sendId, N'click', @url)
	`);
	return target;
}

export type EmailAnalytics = {
	from: string;
	to: string;
	recipients: number;
	opened: number;
	clicked: number;
	openRate: number;
	clickRate: number;
	clickThrough: number;
	totalOpens: number;
	totalClicks: number;
	daily: Array<{ date: string; opens: number; clicks: number }>;
	dailyByTemplate: Array<{
		date: string;
		templateName: string;
		opens: number;
		clicks: number;
	}>;
	sends: Array<{
		id: number;
		recipientName: string;
		recipientEmail: string;
		subject: string;
		templateName: string;
		queuedAt: string;
		opens: number;
		clicks: number;
	}>;
};

export async function listEmailAnalytics(
	from: string,
	to: string,
): Promise<EmailAnalytics> {
	const start = from <= to ? from : to;
	const end = from <= to ? to : from;
	await ensurePrimepulseSchema();
	const pool = await sqlPool();
	const request = pool.request();
	request.input("from", sql.NVarChar(10), start);
	request.input("to", sql.NVarChar(10), end);
	const window = `
		DECLARE @start datetime2 = CONVERT(datetime2, (CAST(@from + N' 00:00:00' AS datetime2) AT TIME ZONE 'Eastern Standard Time') AT TIME ZONE 'UTC');
		DECLARE @end datetime2 = CONVERT(datetime2, (DATEADD(day, 1, CAST(@to + N' 00:00:00' AS datetime2)) AT TIME ZONE 'Eastern Standard Time') AT TIME ZONE 'UTC');
	`;
	const sendsResult = await request.query(`
		${window}
		SELECT
			s.id,
			s.recipientEmail,
			s.recipientName,
			s.subject,
			MAX(t.[name]) AS templateName,
			CONVERT(varchar(33), s.queuedAt, 126) AS queuedAt,
			SUM(CASE WHEN e.kind = N'open' THEN 1 ELSE 0 END) AS opens,
			SUM(CASE WHEN e.kind = N'click' THEN 1 ELSE 0 END) AS clicks
		FROM [primepulse].[EmailSend] s
		LEFT JOIN [primepulse].[EmailTemplate] t ON t.id = s.templateId
		LEFT JOIN [primepulse].[EmailEvent] e ON e.sendId = s.id
		WHERE s.queuedAt >= @start AND s.queuedAt < @end
		GROUP BY s.id, s.recipientEmail, s.recipientName, s.subject, s.queuedAt
		ORDER BY s.queuedAt DESC, s.id DESC;
	`);
	const daysRequest = pool.request();
	daysRequest.input("from", sql.NVarChar(10), start);
	daysRequest.input("to", sql.NVarChar(10), end);
	const daysResult = await daysRequest.query(`
		${window}
		SELECT
			CONVERT(varchar(10), CAST((e.at AT TIME ZONE 'UTC') AT TIME ZONE 'Eastern Standard Time' AS date), 23) AS day,
			ISNULL(MAX(t.[name]), N'') AS templateName,
			SUM(CASE WHEN e.kind = N'open' THEN 1 ELSE 0 END) AS opens,
			SUM(CASE WHEN e.kind = N'click' THEN 1 ELSE 0 END) AS clicks
		FROM [primepulse].[EmailEvent] e
		INNER JOIN [primepulse].[EmailSend] s ON s.id = e.sendId
		LEFT JOIN [primepulse].[EmailTemplate] t ON t.id = s.templateId
		WHERE s.queuedAt >= @start AND s.queuedAt < @end
		GROUP BY CAST((e.at AT TIME ZONE 'UTC') AT TIME ZONE 'Eastern Standard Time' AS date), s.templateId
		ORDER BY day, templateName;
	`);
	const sendRows = sendsResult.recordset ?? [];
	const dayRows = daysResult.recordset ?? [];
	const dailyByTemplate = dayRows.map((row) => ({
		date: String(row.day ?? ""),
		templateName: String(row.templateName ?? ""),
		opens: Number(row.opens ?? 0),
		clicks: Number(row.clicks ?? 0),
	}));
	const dailyTotals = new Map<string, { opens: number; clicks: number }>();
	for (const point of dailyByTemplate) {
		const current = dailyTotals.get(point.date) ?? { opens: 0, clicks: 0 };
		current.opens += point.opens;
		current.clicks += point.clicks;
		dailyTotals.set(point.date, current);
	}
	const sends = sendRows.map((row) => ({
		id: Number(row.id),
		recipientName: String(row.recipientName ?? row.recipientEmail ?? ""),
		recipientEmail: String(row.recipientEmail ?? ""),
		subject: String(row.subject ?? ""),
		templateName: String(row.templateName ?? ""),
		queuedAt: String(row.queuedAt ?? ""),
		opens: Number(row.opens ?? 0),
		clicks: Number(row.clicks ?? 0),
	}));
	const recipients = sends.length;
	const opened = sends.filter((row) => row.opens > 0).length;
	const clicked = sends.filter((row) => row.clicks > 0).length;
	const totalOpens = sends.reduce((sum, row) => sum + row.opens, 0);
	const totalClicks = sends.reduce((sum, row) => sum + row.clicks, 0);
	return {
		from: start,
		to: end,
		recipients,
		opened,
		clicked,
		openRate: recipients ? opened / recipients : 0,
		clickRate: recipients ? clicked / recipients : 0,
		clickThrough: opened ? clicked / opened : 0,
		totalOpens,
		totalClicks,
		daily: [...dailyTotals.entries()]
			.sort(([left], [right]) => left.localeCompare(right))
			.map(([date, counts]) => ({ date, ...counts })),
		dailyByTemplate,
		sends,
	};
}
