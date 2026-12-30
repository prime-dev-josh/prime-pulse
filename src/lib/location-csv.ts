import type { TemplateKind } from "#/lib/types";
import { isLocationKind } from "#/lib/types";
import type { ServiceBusAttachment } from "#/server/serviceBus";

export type LocationCsvRow = {
	state: string;
	office: string;
	name: string;
	kind: string;
	date: string;
	years: string;
};

export type CsvColumn<T> = {
	header: string;
	value: (row: T) => string;
};

function csvCell(value: string) {
	if (/[",\r\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
	return value;
}

function milestoneLabel(kind: LocationCsvRow["kind"]) {
	if (kind === "birthday") return "Birthday";
	if (kind === "hired") return "New hire";
	return "Anniversary";
}

export function csvTable<T>(rows: T[], columns: Array<CsvColumn<T>>) {
	const lines = [
		columns.map((column) => column.header),
		...rows.map((row) => columns.map((column) => column.value(row))),
	];
	return `\uFEFF${lines.map((line) => line.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export function locationTableCsv(rows: LocationCsvRow[]) {
	const showKind = new Set(rows.map((row) => row.kind)).size > 1;
	const showYears = rows.some((row) => row.years);
	const columns: Array<CsvColumn<LocationCsvRow>> = [
		{ header: "State", value: (row) => row.state },
		{ header: "Office", value: (row) => row.office },
		{ header: "Teammate", value: (row) => row.name },
		...(showKind
			? [
					{
						header: "Milestone",
						value: (row: LocationCsvRow) => milestoneLabel(row.kind),
					},
				]
			: []),
		{ header: "Date", value: (row) => row.date },
		...(showYears
			? [{ header: "Years", value: (row: LocationCsvRow) => row.years }]
			: []),
	];
	return csvTable(rows, columns);
}

function fileSlug(value: string) {
	return value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}

export function csvFileName(kind: TemplateKind, month = "") {
	const slug = fileSlug(month);
	const base = kind.replaceAll("_", "-");
	return slug ? `${base}-${slug}.csv` : `${base}.csv`;
}

export function csvAttachment(
	kind: TemplateKind,
	csv: string,
	month = "",
): ServiceBusAttachment {
	return {
		Name: csvFileName(kind, month),
		ContentType: "text/csv",
		ContentBytes: Buffer.from(csv, "utf8").toString("base64"),
	};
}

export function locationCsvAttachment(
	rows: LocationCsvRow[],
	kind: TemplateKind,
	month = "",
): ServiceBusAttachment | null {
	if (!isLocationKind(kind)) return null;
	return csvAttachment(kind, locationTableCsv(rows), month);
}
