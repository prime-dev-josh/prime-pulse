import { type BodyMedia, splitEmailBody } from "#/lib/email-body";
import { formatInlineToEmailHtml, stripFormatTags } from "#/lib/email-format";
import { PRIME_AE_LOGO_WHITE_SRC } from "#/lib/email-logo";

const ORANGE = "#F15D2C";
const INDIGO = "#243D8A";
export const EMAIL_INK = "#231B4B";
export const EMAIL_FONT = "Archivo, Arial, Helvetica, sans-serif";
export const EMAIL_BODY_SIZE_PX = 15;
export const EMAIL_BODY_LINE_HEIGHT = 1.6;
const INK = EMAIL_INK;
const MUTED = "#5b5f73";
const RULE = "#e7e7ee";
const SOFT = "#f6f6f9";
const FONT = EMAIL_FONT;
const TAGLINE = "We Make Everything Around Us Better.";
const SITE = "www.primeeng.com";
const LIST_LINE = /^•\s+(.+?)\s+[—–-]\s+(birthday|anniversary)\s+(.+)$/i;

/** srcDoc needs a doctype so the 640px card is honored. The queued body stays a fragment for the worker wrapper. */
export function emailPreviewSrcDoc(fragment: string) {
	return `<!DOCTYPE html>
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style type="text/css">html,body{margin:0!important;padding:0!important;background:#eef0f6!important;}</style>
</head>
<body style="margin:0;padding:0;background:#eef0f6">${fragment}</body>
</html>`;
}

export function renderEmailPreviewHtml({
	subject,
	body,
	media = [],
	origin = "",
	disclaimer = true,
}: {
	subject: string;
	body: string;
	media?: BodyMedia[];
	origin?: string;
	disclaimer?: boolean;
}) {
	const heading = subject.trim() || "Preview";
	const logo =
		PRIME_AE_LOGO_WHITE_SRC ||
		`${origin.replace(/\/$/, "")}/prime-ae-logo-white.png`;
	return `<style type="text/css">html,body{margin:0!important;padding:0!important;background:#eef0f6!important;}</style>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef0f6" style="margin:0;padding:0;width:100%;background:#eef0f6;border-collapse:collapse">
  <tr><td align="center" valign="top" bgcolor="#eef0f6" style="margin:0;padding:24px 12px;background:#eef0f6">
    <table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:640px;max-width:100%;background:#ffffff;border-collapse:collapse;table-layout:fixed">
      <tr><td bgcolor="${ORANGE}" style="background:${ORANGE};padding:14px 28px">
        <img src="${logo}" width="150" height="84" alt="PRIME AE" style="display:block;border:0;outline:none;text-decoration:none;width:150px;height:auto">
      </td></tr>
      <tr><td style="padding:28px 28px 8px;word-break:break-word">
        <h1 style="margin:0 0 18px;font:800 24px/1.25 ${FONT};color:${INDIGO}">${escapeHtml(heading)}</h1>
        ${renderBodyHtml(body, media)}
      </td></tr>
      <tr><td style="padding:18px 28px 22px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${RULE}"><tr>
          <td style="padding-top:12px;font:700 12px/1.4 ${FONT};color:${ORANGE}">${TAGLINE}</td>
          <td align="right" style="padding-top:12px;font:700 12px/1.4 ${FONT};color:${INDIGO}">${SITE}</td>
        </tr></table>
        ${disclaimer ? `<div style="margin-top:8px;font:11px/1.5 ${FONT};color:${MUTED}">This is a Prime Pulse milestone note. Nothing is sent from this preview.</div>` : ""}
      </td></tr>
    </table>
  </td></tr>
</table>
`;
}

function renderBodyHtml(body: string, media: BodyMedia[]) {
	const blocks = splitEmailBody(body, media);
	const parts: string[] = [];
	for (const block of blocks) {
		if (block.type === "text") {
			for (const paragraph of paragraphs(block.value)) {
				const list = parseEmployeeList(stripFormatTags(paragraph));
				parts.push(
					list
						? renderEmployeeTable(list.rows, list.title)
						: `<p style="margin:0 0 14px;font:${EMAIL_BODY_SIZE_PX}px/${EMAIL_BODY_LINE_HEIGHT} ${FONT};color:${INK}">${formatInlineToEmailHtml(paragraph)}</p>`,
				);
			}
			continue;
		}
		const width = block.width ? ` width="${block.width}"` : "";
		const widthStyle = block.width
			? `width:${block.width}px;max-width:100%;`
			: "max-width:100%;";
		parts.push(
			`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;border-collapse:collapse"><tr><td align="center" style="text-align:center"><img src="${escapeHtml(block.src)}" alt="${escapeHtml(block.alt)}"${width} style="display:block;margin:0 auto;border:0;${widthStyle}height:auto;border-radius:4px"></td></tr></table>`,
		);
	}
	return parts.join("");
}

type EmployeeListRow = {
	name: string;
	kind: "birthday" | "anniversary";
	date: string;
	years: string;
	office: string;
};

function parseEmployeeList(
	text: string,
): { title: string | null; rows: EmployeeListRow[] } | null {
	const lines = text
		.replace(/\r\n/g, "\n")
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
	if (lines.length === 0) return null;
	let title: string | null = null;
	let start = 0;
	if (lines[0] && !parseEmployeeListLine(lines[0])) {
		title = lines[0];
		start = 1;
	}
	if (start >= lines.length) return null;
	const rows: EmployeeListRow[] = [];
	for (const line of lines.slice(start)) {
		const row = parseEmployeeListLine(line);
		if (!row) return null;
		rows.push(row);
	}
	return { title, rows };
}

function parseEmployeeListLine(line: string): EmployeeListRow | null {
	const match = LIST_LINE.exec(line);
	if (!match) return null;
	let rest = match[3]?.trim() ?? "";
	let office = "";
	const officeAt = rest.lastIndexOf(" · ");
	if (officeAt >= 0) {
		office = rest.slice(officeAt + 3).trim();
		rest = rest.slice(0, officeAt).trim();
	}
	let years = "";
	const yearsMatch = /\s+\((\d+)\s+years?\)$/i.exec(rest);
	if (yearsMatch) {
		years = yearsMatch[1] ?? "";
		rest = rest.slice(0, yearsMatch.index).trim();
	}
	const kind = match[2]?.toLowerCase();
	if (kind !== "birthday" && kind !== "anniversary") return null;
	const name = match[1]?.trim() ?? "";
	const date = rest;
	if (!name || !date) return null;
	return { name, kind, date, years, office };
}

function renderEmployeeTable(
	rows: EmployeeListRow[],
	titleOverride?: string | null,
) {
	const showYears = rows.some((row) => row.years);
	const showKind = new Set(rows.map((row) => row.kind)).size > 1;
	const columns = [
		{
			key: "name",
			label: "Teammate",
			width: showKind || showYears ? "28%" : "36%",
		},
		...(showKind ? [{ key: "kind", label: "Milestone", width: "18%" }] : []),
		{ key: "date", label: "Date", width: "22%" },
		...(showYears ? [{ key: "years", label: "Years", width: "12%" }] : []),
		{ key: "office", label: "Office", width: "auto" },
	] as const;
	const title = titleOverride?.trim() || tableTitle(rows);
	const head = columns
		.map(
			(column) =>
				`<td valign="top" width="${column.width}" style="padding:6px 8px 6px ${column.key === "name" ? "16" : "8"}px;font:700 11px/1.4 ${FONT};letter-spacing:0.4px;text-transform:uppercase;color:${MUTED}">${escapeHtml(column.label)}</td>`,
		)
		.join("");
	const body = rows
		.map((row, index) => {
			const bg = index % 2 === 0 ? "#ffffff" : SOFT;
			const values: Record<string, string> = {
				name: row.name,
				kind: row.kind === "birthday" ? "Birthday" : "Anniversary",
				date: row.date,
				years: row.years || "—",
				office: row.office || "—",
			};
			const cells = columns
				.map((column) => {
					const value = values[column.key] ?? "—";
					const isName = column.key === "name";
					return `<td valign="top" bgcolor="${bg}" style="background:${bg};padding:8px 8px 8px ${isName ? "16" : "8"}px;font:${isName ? "600 13px/1.45" : "13px/1.45"} ${FONT};color:${value === "—" ? MUTED : INK}">${escapeHtml(value)}</td>`;
				})
				.join("");
			return `<tr>${cells}</tr>`;
		})
		.join("");
	return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px;border:1px solid ${RULE};border-top:4px solid ${ORANGE}">
  <tr><td colspan="${columns.length}" style="padding:12px 16px 6px;font:700 11px/1.4 ${FONT};letter-spacing:1.2px;text-transform:uppercase;color:${INDIGO}">${escapeHtml(title)}</td></tr>
  <tr>${head}</tr>
  ${body}
  <tr><td colspan="${columns.length}" style="height:6px;line-height:6px;font-size:0">&nbsp;</td></tr>
</table>`;
}

function tableTitle(rows: EmployeeListRow[]) {
	const kinds = new Set(rows.map((row) => row.kind));
	if (kinds.size === 1 && kinds.has("birthday")) return "Birthdays";
	if (
		kinds.size === 1 &&
		kinds.has("anniversary") &&
		rows.every((row) => row.years)
	) {
		return "Milestones";
	}
	if (kinds.size === 1 && kinds.has("anniversary")) return "Anniversaries";
	return "Teammates";
}

function paragraphs(text: string) {
	return text
		.replace(/\r\n/g, "\n")
		.split(/\n{2,}/)
		.map((part) => part.trim())
		.filter(Boolean);
}

function escapeHtml(value: string) {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}
