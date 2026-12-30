import {
	type BodyMedia,
	EMAIL_BODY_WIDTH,
	EMAIL_CARD_WIDTH,
	EMAIL_GUTTER_PX,
	splitEmailBody,
} from "#/lib/email-body";
import { formatInlineToEmailHtml, stripFormatTags } from "#/lib/email-format";
import { PRIME_AE_LOGO_WHITE_SRC } from "#/lib/email-logo";
import type { TemplateKind } from "#/lib/types";
import { isLocationKind } from "#/lib/types";

const ORANGE = "#F15D2C";
const INDIGO = "#243D8A";
export const EMAIL_INK = "#231B4B";
/** Arial is the face Outlook and the worker wrapper actually render. */
export const EMAIL_FONT = "Arial, Helvetica, sans-serif";
export const EMAIL_BODY_SIZE_PX = 15;
/** 15px type on a 24px line. Outlook ignores a unitless line-height. */
export const EMAIL_BODY_LINE_PX = 24;
export { EMAIL_BODY_WIDTH, EMAIL_CARD_WIDTH, EMAIL_GUTTER_PX };
/** Blank line between paragraphs in the editor (`\n\n` → one empty line). */
export const EMAIL_PARAGRAPH_GAP_PX = EMAIL_BODY_LINE_PX;
const INK = EMAIL_INK;
const MUTED = "#5b5f73";
const RULE = "#e7e7ee";
const SOFT = "#f6f6f9";
const FONT = EMAIL_FONT;
const TAGLINE = "We Make Everything Around Us Better.";
const SITE = "www.primeeng.com";
const LIST_LINE = /^•\s+(.+?)\s+[—–-]\s+(birthday|anniversary|hired)\s+(.+)$/i;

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
	kind,
	listPlaceLabel = "Office",
}: {
	subject: string;
	body: string;
	media?: BodyMedia[];
	origin?: string;
	disclaimer?: boolean;
	kind?: TemplateKind;
	listPlaceLabel?: "Office" | "Address";
}) {
	const heading = subject.trim() || "Preview";
	const logo =
		PRIME_AE_LOGO_WHITE_SRC ||
		`${origin.replace(/\/$/, "")}/prime-ae-logo-white.png`;
	return `<style type="text/css">html,body{margin:0!important;padding:0!important;background:#eef0f6!important;}</style>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef0f6" style="margin:0;padding:0;width:100%;background:#eef0f6;border-collapse:collapse">
  <tr><td align="center" valign="top" bgcolor="#eef0f6" style="margin:0;padding:24px 12px;background:#eef0f6">
    <table role="presentation" width="${EMAIL_CARD_WIDTH}" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:${EMAIL_CARD_WIDTH}px;background:#ffffff;border-collapse:collapse">
      <tr><td width="${EMAIL_CARD_WIDTH}" bgcolor="${ORANGE}" style="width:${EMAIL_CARD_WIDTH}px;background:${ORANGE};padding:14px ${EMAIL_GUTTER_PX}px">
        <img src="${logo}" width="150" height="84" alt="PRIME AE" style="display:block;border:0;outline:none;text-decoration:none;width:150px;height:84px">
      </td></tr>
      <tr><td width="${EMAIL_CARD_WIDTH}" style="width:${EMAIL_CARD_WIDTH}px;padding:${EMAIL_GUTTER_PX}px ${EMAIL_GUTTER_PX}px 8px">
        ${blockTable(escapeHtml(heading), 18, { font: cssFont(24, 30, "bold", INDIGO) })}
        ${renderBodyHtml(body, media, kind, listPlaceLabel)}
      </td></tr>
      <tr><td width="${EMAIL_CARD_WIDTH}" style="width:${EMAIL_CARD_WIDTH}px;padding:18px ${EMAIL_GUTTER_PX}px 22px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${RULE}"><tr>
          <td style="padding-top:12px;${cssFont(12, 17, "bold", ORANGE)}">${TAGLINE}</td>
          <td align="right" style="padding-top:12px;${cssFont(12, 17, "bold", INDIGO)}"><a href="https://${SITE}" style="color:${INDIGO};text-decoration:none;"><span style="color:${INDIGO};">${SITE}</span></a></td>
        </tr></table>
        ${disclaimer ? `<p style="margin:8px 0 0;${cssFont(11, 17, "normal", MUTED)}">This is a Prime Pulse milestone note. Nothing is sent from this preview.</p>` : ""}
      </td></tr>
    </table>
  </td></tr>
</table>
`;
}

function cssFont(
	size: number,
	linePx: number,
	weight: "normal" | "bold",
	color: string,
) {
	return `font-family:${FONT};font-size:${size}px;line-height:${linePx}px;font-weight:${weight};color:${color};mso-line-height-rule:exactly`;
}

/** Fixed-width row. Padding on the cell is the gap Outlook will keep. */
function blockTable(
	html: string,
	padBottom: number,
	options?: { font?: string; align?: "left" | "center"; image?: boolean },
) {
	// An exact 24px line-height on this cell clips the picture down to one line.
	const type = options?.image
		? "font-size:0;line-height:normal;"
		: (options?.font ??
			cssFont(EMAIL_BODY_SIZE_PX, EMAIL_BODY_LINE_PX, "normal", INK));
	const align = options?.align ?? "left";
	return `<table role="presentation" width="${EMAIL_BODY_WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${EMAIL_BODY_WIDTH}px;border-collapse:collapse"><tr><td align="${align}" style="padding:0 0 ${padBottom}px 0;text-align:${align};${type}">${html}</td></tr></table>`;
}

function renderBodyHtml(
	body: string,
	media: BodyMedia[],
	kind: TemplateKind | undefined,
	listPlaceLabel: "Office" | "Address",
) {
	const blocks = splitEmailBody(body, media);
	const parts: string[] = [];
	for (const block of blocks) {
		if (block.type === "text") {
			const items = paragraphs(block.value);
			items.forEach((paragraph, index) => {
				const list = parseEmployeeList(stripFormatTags(paragraph));
				const gap = index < items.length - 1 ? EMAIL_PARAGRAPH_GAP_PX : 0;
				parts.push(
					list
						? renderEmployeeTable(
								list.groups,
								list.title,
								listPlaceLabel,
								kind == null || !isLocationKind(kind),
							)
						: blockTable(formatInlineToEmailHtml(paragraph), gap),
				);
			});
			continue;
		}
		const width = block.width ? ` width="${block.width}"` : "";
		const height = block.height ? ` height="${block.height}"` : "";
		const widthStyle = block.width ? `width:${block.width}px;` : "";
		const heightStyle = block.height ? `height:${block.height}px;` : "";
		parts.push(
			blockTable(
				`<img src="${escapeHtml(block.src)}" alt="${escapeHtml(block.alt)}"${width}${height} style="display:block;margin:0 auto;border:0;${widthStyle}${heightStyle}">`,
				EMAIL_PARAGRAPH_GAP_PX,
				{ align: "center", image: true },
			),
		);
	}
	return parts.join("");
}

export type EmployeeListRow = {
	name: string;
	kind: "birthday" | "anniversary" | "hired";
	date: string;
	years: string;
	office: string;
	address: string;
	title: string;
};

export function parseEmployeeList(text: string): {
	title: string | null;
	groups: Array<{ heading: string | null; rows: EmployeeListRow[] }>;
} | null {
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
	const groups: Array<{ heading: string | null; rows: EmployeeListRow[] }> = [];
	let heading: string | null = null;
	let rows: EmployeeListRow[] = [];
	for (const line of lines.slice(start)) {
		const row = parseEmployeeListLine(line);
		if (row) {
			rows.push(row);
			continue;
		}
		if (rows.length) {
			groups.push({ heading, rows });
			rows = [];
		}
		heading = line;
	}
	if (rows.length) groups.push({ heading, rows });
	if (!groups.length) return null;
	return { title, groups };
}

function parseEmployeeListLine(line: string): EmployeeListRow | null {
	const match = LIST_LINE.exec(line);
	if (!match) return null;
	let rest = match[3]?.trim() ?? "";
	let office = "";
	const kind = match[2]?.toLowerCase();
	if (kind !== "hired") {
		const officeAt = rest.lastIndexOf(" · ");
		if (officeAt >= 0) {
			office = rest.slice(officeAt + 3).trim();
			rest = rest.slice(0, officeAt).trim();
		}
	}
	let years = "";
	const yearsMatch = /\s+\((\d+)\s+years?\)$/i.exec(rest);
	if (yearsMatch) {
		years = yearsMatch[1] ?? "";
		rest = rest.slice(0, yearsMatch.index).trim();
	}
	if (kind !== "birthday" && kind !== "anniversary" && kind !== "hired") {
		return null;
	}
	const name = match[1]?.trim() ?? "";
	let address = "";
	let title = "";
	if (kind === "hired") {
		const parts = rest.split(" · ").map((part) => part.trim());
		rest = parts[0] ?? "";
		if (parts.length >= 4) {
			title = parts[1] ?? "";
			office = parts[2] ?? "";
			address = parts.slice(3).join(" · ");
		} else {
			office = parts[1] ?? "";
			address = parts.slice(2).join(" · ");
		}
	}
	const date = rest;
	if (!name || !date) return null;
	return { name, kind, date, years, office, address, title };
}

function renderEmployeeTable(
	groups: Array<{ heading: string | null; rows: EmployeeListRow[] }>,
	titleOverride?: string | null,
	listPlaceLabel: "Office" | "Address" = "Office",
	showColumnHeaders = true,
) {
	const rows = groups.flatMap((group) => group.rows);
	const showYears = rows.some((row) => row.years);
	const showKind = new Set(rows.map((row) => row.kind)).size > 1;
	const showHirePlace = rows.every((row) => row.kind === "hired");
	const showPlace = groups.every((group) => !group.heading);
	const columns = [
		{
			key: "name",
			label: "Teammate",
			width: showHirePlace
				? "18%"
				: showKind || showYears
					? "24%"
					: showPlace
						? "36%"
						: "62%",
		},
		...(showKind ? [{ key: "kind", label: "Milestone", width: "16%" }] : []),
		...(showHirePlace ? [{ key: "title", label: "Title", width: "18%" }] : []),
		{
			key: "date",
			label: showHirePlace ? "Hire date" : "Date",
			width: showHirePlace ? "16%" : showPlace ? "20%" : "38%",
		},
		...(showYears ? [{ key: "years", label: "Years", width: "10%" }] : []),
		...(showHirePlace
			? [
					{ key: "office", label: "Office", width: "20%" },
					{ key: "address", label: "Address", width: "auto" },
				]
			: showPlace
				? [{ key: "office", label: listPlaceLabel, width: "auto" }]
				: []),
	] as const;
	const title = titleOverride?.trim() || tableTitle(rows);
	const tableReset =
		"border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;";
	const head = columns
		.map(
			(column) =>
				`<td valign="top" width="${column.width}" style="padding:6px 8px 6px ${column.key === "name" ? "16" : "8"}px;${cssFont(11, 15, "bold", MUTED)};letter-spacing:0.4px;text-transform:uppercase;">${escapeHtml(column.label)}</td>`,
		)
		.join("");
	const headerRow = showColumnHeaders
		? `<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;${tableReset}"><tr>${head}</tr></table></td></tr>`
		: "";
	const body = groups
		.map((group) => {
			const heading = group.heading?.trim();
			const headingRow = heading
				? `<tr><td style="padding:10px 16px 6px;border-bottom:2px solid ${INDIGO};${cssFont(12, 16, "bold", ORANGE)}">${escapeHtml(heading)}</td></tr>`
				: "";
			const people = group.rows
				.map((row, index) => {
					const bg = index % 2 === 0 ? "#ffffff" : SOFT;
					const values: Record<string, string> = {
						name: row.name,
						kind:
							row.kind === "birthday"
								? "Birthday"
								: row.kind === "hired"
									? "New hire"
									: "Anniversary",
						date: row.date,
						years: row.years || "—",
						office: row.office || "—",
						address: row.address || "—",
						title: row.title || "—",
					};
					const cells = columns
						.map((column) => {
							const value = values[column.key] ?? "—";
							const isName = column.key === "name";
							return `<td valign="top" width="${column.width}" bgcolor="${bg}" style="background:${bg};padding:8px 8px 8px ${isName ? "16" : "8"}px;${cssFont(13, 19, isName ? "bold" : "normal", value === "—" ? MUTED : INK)}">${escapeHtml(value)}</td>`;
						})
						.join("");
					return `<tr>${cells}</tr>`;
				})
				.join("");
			return `${headingRow ? `<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;${tableReset}">${headingRow}</table></td></tr>` : ""}<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;${tableReset}">${people}</table></td></tr>`;
		})
		.join("");
	return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px;border:1px solid ${RULE};${tableReset}">
  <tr><td bgcolor="${ORANGE}" style="background:${ORANGE};padding:10px 16px;${cssFont(11, 15, "bold", "#ffffff")};letter-spacing:1.2px;text-transform:uppercase;">${escapeHtml(title)}</td></tr>
  ${headerRow}
  ${body}
</table>`;
}

function tableTitle(rows: EmployeeListRow[]) {
	const kinds = new Set(rows.map((row) => row.kind));
	if (kinds.size === 1 && kinds.has("hired")) return "New hires";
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
