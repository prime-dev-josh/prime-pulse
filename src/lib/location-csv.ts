import { stripFormatTags } from "#/lib/email-format";
import { parseEmployeeList } from "#/lib/email-preview";

export type EmailAttachment = {
	Name: string;
	ContentType: string;
	ContentBytes: string;
};

type LocationCsvRow = {
	state: string;
	office: string;
	name: string;
	kind: string;
	date: string;
	years: string;
};

function csvCell(value: string) {
	if (/[",\r\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
	return value;
}

function paragraphs(text: string) {
	return text
		.replace(/\r\n/g, "\n")
		.split(/\n{2,}/)
		.map((part) => part.trim())
		.filter(Boolean);
}

function milestoneLabel(kind: LocationCsvRow["kind"]) {
	if (kind === "birthday") return "Birthday";
	if (kind === "hired") return "New hire";
	return "Anniversary";
}

export function locationTableRows(body: string): LocationCsvRow[] {
	const rows: LocationCsvRow[] = [];
	for (const paragraph of paragraphs(body)) {
		const list = parseEmployeeList(stripFormatTags(paragraph));
		if (!list) continue;
		const state = list.title?.trim() ?? "";
		for (const group of list.groups) {
			const office = group.heading?.trim() ?? "";
			for (const row of group.rows) {
				rows.push({
					state,
					office,
					name: row.name,
					kind: row.kind,
					date: row.date,
					years: row.years,
				});
			}
		}
	}
	return rows;
}

export function locationTableCsv(body: string) {
	const rows = locationTableRows(body);
	const showKind = new Set(rows.map((row) => row.kind)).size > 1;
	const showYears = rows.some((row) => row.years);
	const header = [
		"State",
		"Office",
		"Teammate",
		...(showKind ? ["Milestone"] : []),
		"Date",
		...(showYears ? ["Years"] : []),
	];
	const lines = [
		header,
		...rows.map((row) => [
			row.state,
			row.office,
			row.name,
			...(showKind ? [milestoneLabel(row.kind)] : []),
			row.date,
			...(showYears ? [row.years] : []),
		]),
	];
	return `\uFEFF${lines.map((line) => line.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

function fileSlug(value: string) {
	return value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}

export function locationCsvAttachment(
	body: string,
	month = "",
): EmailAttachment {
	const slug = fileSlug(month);
	const name = slug
		? `location-birthdays-${slug}.csv`
		: "location-birthdays.csv";
	return {
		Name: name,
		ContentType: "text/csv",
		ContentBytes: Buffer.from(locationTableCsv(body), "utf8").toString(
			"base64",
		),
	};
}
