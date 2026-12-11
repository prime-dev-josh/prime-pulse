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
	recipients: number;
	openRate: number;
	totalOpens: number;
	daily: EngagementDaily[];
	sends: EngagementSend[];
};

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
