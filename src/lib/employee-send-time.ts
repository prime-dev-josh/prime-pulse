import { normalizeSendAt } from "#/lib/dates";

/** Minutes after `sendAt` (inclusive) that employee day-of mail may still go out. */
export const EMPLOYEE_SEND_WINDOW_MINUTES = 120;

function clockToMinutes(time: string) {
	const [hour, minute] = normalizeSendAt(time).split(":").map(Number);
	return hour * 60 + minute;
}

function minutesToClock(total: number) {
	const capped = Math.min(Math.max(0, total), 23 * 60 + 59);
	const hour = Math.floor(capped / 60);
	const minute = capped % 60;
	return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function addMinutesToClock(time: string, minutes: number) {
	return minutesToClock(clockToMinutes(time) + minutes);
}

function isRoundQuarterMinute(minute: number) {
	return minute % 15 === 0;
}

function organicOffsets(sendAt: string, windowMinutes: number) {
	const start = clockToMinutes(sendAt);
	const offsets: number[] = [];
	for (let offset = 0; offset <= windowMinutes; offset++) {
		const minute = (start + offset) % 60;
		if (isRoundQuarterMinute(minute)) continue;
		offsets.push(offset);
	}
	return offsets;
}

function organicSeed(
	templateId: number,
	associateOID: string,
	milestoneDate: string,
	sendAt: string,
) {
	return `${templateId}|${associateOID}|${milestoneDate}|${sendAt}`;
}

function hashSeed(seed: string) {
	let hash = 2_166_136_261;
	for (let index = 0; index < seed.length; index++) {
		hash ^= seed.charCodeAt(index);
		hash = Math.imul(hash, 16_777_619);
	}
	return hash >>> 0;
}

/** Stable pseudo-random send clock (ET, HH:MM) for one employee note on one day. */
export function employeeOrganicSendAt(
	templateId: number,
	associateOID: string,
	milestoneDate: string,
	sendAt: string,
) {
	const base = normalizeSendAt(sendAt);
	const offsets = organicOffsets(base, EMPLOYEE_SEND_WINDOW_MINUTES);
	if (!offsets.length) return addMinutesToClock(base, 7);
	const pick = hashSeed(
		organicSeed(templateId, associateOID, milestoneDate, base),
	);
	const offset = offsets[pick % offsets.length] ?? offsets[0] ?? 7;
	return addMinutesToClock(base, offset);
}

export function employeeSendWindowEnd(sendAt: string) {
	return addMinutesToClock(sendAt, EMPLOYEE_SEND_WINDOW_MINUTES);
}

/** Due once ET clock reaches the organic time, or after the window ends (catch-up). */
export function isEmployeeOrganicSendDue(
	now: string,
	sendAt: string,
	organicAt: string,
) {
	const clock = normalizeSendAt(now);
	const start = normalizeSendAt(sendAt);
	if (clock < start) return false;
	if (clock >= normalizeSendAt(organicAt)) return true;
	return clock >= employeeSendWindowEnd(start);
}