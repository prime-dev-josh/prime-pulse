import { addDays } from "#/lib/schedule";

export type EngagementDaily = { date: string; opens: number };

export type EngagementSend = {
	id: number;
	recipientName: string;
	recipientEmail: string;
	templateName: string;
	queuedAt: string;
	opens: number;
};

export type EngagementReport = {
	from: string;
	to: string;
	templateName?: string;
	recipients: number;
	openRate: number;
	totalOpens: number;
	daily: EngagementDaily[];
	sends: EngagementSend[];
};

export type TemplateEngagement = {
	templateName: string;
	recipients: number;
	opened: number;
	openRate: number;
	totalOpens: number;
};

export function templateLabel(name: string) {
	const trimmed = name.trim();
	return trimmed || "—";
}

function templateEngagement(
	templateName: string,
	group?: { recipients: number; opened: number; totalOpens: number },
): TemplateEngagement {
	const recipients = group?.recipients ?? 0;
	const opened = group?.opened ?? 0;
	return {
		templateName,
		recipients,
		opened,
		totalOpens: group?.totalOpens ?? 0,
		openRate: recipients ? opened / recipients : 0,
	};
}

export function summarizeByTemplate(
	sends: EngagementSend[],
	catalog: string[] = [],
): TemplateEngagement[] {
	const groups = new Map<
		string,
		{ recipients: number; opened: number; totalOpens: number }
	>();
	for (const send of sends) {
		const templateName = templateLabel(send.templateName);
		const group = groups.get(templateName) ?? {
			recipients: 0,
			opened: 0,
			totalOpens: 0,
		};
		group.recipients += 1;
		if (send.opens > 0) group.opened += 1;
		group.totalOpens += send.opens;
		groups.set(templateName, group);
	}
	const seen = new Set<string>();
	const rows: TemplateEngagement[] = [];
	for (const name of catalog) {
		const templateName = templateLabel(name);
		if (seen.has(templateName)) continue;
		seen.add(templateName);
		rows.push(templateEngagement(templateName, groups.get(templateName)));
	}
	const extras = [...groups.keys()]
		.filter((templateName) => !seen.has(templateName))
		.sort((left, right) => left.localeCompare(right));
	for (const templateName of extras) {
		rows.push(templateEngagement(templateName, groups.get(templateName)));
	}
	return rows;
}

export function engagementForTemplate(
	report: EngagementReport,
	dailyByTemplate: Array<{ date: string; templateName: string; opens: number }>,
	templateName: string | null,
): EngagementReport {
	if (!templateName) return { ...report, templateName: undefined };
	const sends = report.sends.filter(
		(send) => templateLabel(send.templateName) === templateName,
	);
	const recipients = sends.length;
	const opened = sends.filter((send) => send.opens > 0).length;
	return {
		...report,
		templateName,
		recipients,
		openRate: recipients ? opened / recipients : 0,
		totalOpens: sends.reduce((sum, send) => sum + send.opens, 0),
		daily: dailyByTemplate
			.filter((point) => templateLabel(point.templateName) === templateName)
			.map((point) => ({ date: point.date, opens: point.opens })),
		sends,
	};
}

const MAX_DAYS = 400;
export const TABLE_ROWS_PER_PAGE = 12;

export function dailySeries(
	from: string,
	to: string,
	daily: EngagementDaily[],
) {
	const start = from <= to ? from : to;
	const end = from <= to ? to : from;
	const opens = new Map(
		daily.map((point) => [point.date.slice(0, 10), point.opens]),
	);
	const series: EngagementDaily[] = [];
	let cursor = start;
	for (let guard = 0; guard < MAX_DAYS && cursor <= end; guard += 1) {
		series.push({ date: cursor, opens: opens.get(cursor) ?? 0 });
		const next = addDays(cursor, 1);
		if (next === cursor) break;
		cursor = next;
	}
	return series;
}

export function chartGeometry(
	series: EngagementDaily[],
	width = 720,
	height = 220,
	pad = 28,
) {
	const max = Math.max(1, ...series.map((point) => point.opens));
	const step = series.length > 1 ? (width - pad * 2) / (series.length - 1) : 0;
	const yOf = (value: number) =>
		height - pad - (value / max) * (height - pad * 2);
	const points = series.map((point, index) => ({
		...point,
		x: series.length === 1 ? width / 2 : pad + index * step,
		y: yOf(point.opens),
	}));
	const d = points
		.map(
			(point, index) =>
				`${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`,
		)
		.join(" ");
	return { width, height, pad, max, points, d };
}

export function tablePages<T>(rows: T[], size = TABLE_ROWS_PER_PAGE) {
	if (rows.length === 0) return [[] as T[]];
	const pages: T[][] = [];
	for (let index = 0; index < rows.length; index += size) {
		pages.push(rows.slice(index, index + size));
	}
	return pages;
}

export function engagementFileName(
	from: string,
	to: string,
	extension: "pdf" | "csv",
) {
	const start = from <= to ? from : to;
	const end = from <= to ? to : from;
	return `engagement-${start}-to-${end}.${extension}`;
}

function csvCell(value: string | number) {
	const text = String(value);
	if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
	return text;
}

export function engagementCsv(
	report: EngagementReport,
	sentLabel: (iso: string) => string,
) {
	const lines = [
		["Name", "Email", "Template", "Sent", "Opens"].join(","),
		...report.sends.map((send) =>
			[
				send.recipientName,
				send.recipientEmail,
				send.templateName,
				sentLabel(send.queuedAt),
				send.opens,
			]
				.map(csvCell)
				.join(","),
		),
	];
	return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function downloadBlob(blob: Blob, filename: string) {
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	document.body.appendChild(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
}
