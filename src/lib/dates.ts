import { DEFAULT_SEND_AT } from "#/lib/types";

export function normalizeSendAt(value: string | null | undefined) {
	const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? "").trim());
	if (!match) return DEFAULT_SEND_AT;
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	if (hour > 23 || minute > 59) return DEFAULT_SEND_AT;
	return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function sendAtMinutes(value: string | null | undefined) {
	const [hour, minute] = normalizeSendAt(value).split(":").map(Number);
	return hour * 60 + minute;
}

export function sendAtFromMinutes(total: number) {
	const clamped = Math.min(23 * 60 + 59, Math.max(0, Math.round(total)));
	const hour = Math.floor(clamped / 60);
	const minute = clamped % 60;
	return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function defaultSendUntil(sendAt: string | null | undefined) {
	return sendAtFromMinutes(sendAtMinutes(sendAt) + 120);
}

export function sendWindowIsValid(
	sendAt: string | null | undefined,
	sendUntil: string | null | undefined,
) {
	return sendAtMinutes(sendUntil) >= sendAtMinutes(sendAt) + 1;
}

export function normalizeSendUntil(
	sendAt: string | null | undefined,
	sendUntil: string | null | undefined,
) {
	const start = normalizeSendAt(sendAt);
	const end = sendUntil?.trim()
		? normalizeSendAt(sendUntil)
		: defaultSendUntil(start);
	return sendAtMinutes(end) < sendAtMinutes(start) ? start : end;
}

export function windowSendAt(
	seed: string,
	sendAt: string | null | undefined,
	sendUntil: string | null | undefined,
) {
	const start = sendAtMinutes(sendAt);
	const end = sendAtMinutes(normalizeSendUntil(sendAt, sendUntil));
	if (end <= start) return sendAtFromMinutes(start);
	let hash = 2166136261;
	for (let index = 0; index < seed.length; index += 1) {
		hash ^= seed.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
	}
	const span = end - start;
	return sendAtFromMinutes(start + ((hash >>> 0) % (span + 1)));
}

export function formatSendAt(value: string | null | undefined) {
	const [hour, minute] = normalizeSendAt(value).split(":").map(Number);
	return new Intl.DateTimeFormat("en-US", {
		hour: "numeric",
		minute: "2-digit",
		hour12: true,
		timeZone: "UTC",
	}).format(new Date(Date.UTC(2000, 0, 1, hour, minute)));
}

export function formatDate(iso: string | null) {
	if (!iso) return "No date";
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
	if (!match) return "No date";
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (month < 1 || month > 12 || day < 1 || day > 31) return "No date";
	const date = new Date(Date.UTC(year === 0 ? 2000 : year, month - 1, day));
	return new Intl.DateTimeFormat("en-US", {
		month: "short",
		day: "numeric",
		...(year === 0 ? {} : { year: "numeric" as const }),
		timeZone: "UTC",
	}).format(date);
}

export function formatMonthDay(iso: string | null) {
	if (!iso) return "No date";
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
	if (!match) return "No date";
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (month < 1 || month > 12 || day < 1 || day > 31) return "No date";
	return new Intl.DateTimeFormat("en-US", {
		month: "short",
		day: "numeric",
		timeZone: "UTC",
	}).format(new Date(Date.UTC(2000, month - 1, day)));
}

export function dateNote(iso: string | null) {
	return iso?.startsWith("0000-") ? "Year not in ADP" : null;
}

export function formatTimestamp(value: string) {
	const iso = /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`;
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return value;
	return new Intl.DateTimeFormat("en-US", {
		month: "short",
		day: "numeric",
		year: "numeric",
		hour: "numeric",
		minute: "2-digit",
	}).format(date);
}
