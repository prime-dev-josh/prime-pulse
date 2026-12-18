export const BODY_FONT_SIZES = [12, 14, 15, 18, 22, 28] as const;

export const BODY_TEXT_COLORS = [
	{ label: "Navy", value: "#231b4b", swatch: "var(--brand-dark)" },
	{ label: "Indigo", value: "#24338a", swatch: "var(--brand-indigo)" },
	{ label: "Orange", value: "#f15d2a", swatch: "var(--brand-orange)" },
	{
		label: "Orange dark",
		value: "#ce451d",
		swatch: "var(--brand-orange-dark)",
	},
	{ label: "Jade", value: "#00ad72", swatch: "var(--brand-jade)" },
	{ label: "Red", value: "#d13438", swatch: "var(--brand-red)" },
] as const;

export const BODY_HIGHLIGHT_COLORS = [
	{ label: "Yellow highlight", value: "#ffe566" },
	{ label: "Orange highlight", value: "#ffd0bf" },
	{ label: "Jade highlight", value: "#b6eed9" },
	{ label: "Indigo highlight", value: "#cfd5f5" },
	{ label: "Red highlight", value: "#f8c9c9" },
] as const;

const MIN_SIZE = 10;
const MAX_SIZE = 48;
const FORMAT_OPEN = /^<(b|i|u|strong|em|span|a)(\s+[^<>]*?)?\s*>/i;
const FORMAT_CLOSE = /^<\/(b|i|u|strong|em|span|a)\s*>/i;
const EMAIL_HREF = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ENTITY = /^&(amp|lt|gt|quot|nbsp|#39|#x27|#160);/i;

export type FormatMarks = {
	bold?: boolean;
	italic?: boolean;
	underline?: boolean;
	color?: string;
	highlight?: string;
	fontSize?: number;
	href?: string;
};

type FormatTag = "b" | "i" | "u" | "span" | "a";

type FormatToken =
	| { type: "text"; value: string }
	| { type: "open"; tag: FormatTag; marks: FormatMarks }
	| { type: "close"; tag: FormatTag };

export function unwrapNbsp(value: string) {
	return value.replaceAll("\u00a0", " ");
}

export function escapeHtml(value: string) {
	return unwrapNbsp(value)
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

export function normalizeColor(
	value: string | null | undefined,
): string | null {
	if (!value) return null;
	const raw = value.trim().toLowerCase();
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
	if (hex?.[1]) {
		if (hex[1].length === 3) {
			const [r, g, b] = hex[1];
			return `#${r}${r}${g}${g}${b}${b}`;
		}
		return `#${hex[1]}`;
	}
	const rgb =
		/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(raw) ??
		/^rgba?\(\s*(\d+)\s+(\d+)\s+(\d+)/i.exec(raw);
	if (!rgb) return null;
	const parts = [rgb[1], rgb[2], rgb[3]].map((part) =>
		Math.max(0, Math.min(255, Number(part)))
			.toString(16)
			.padStart(2, "0"),
	);
	return `#${parts.join("")}`;
}

export function sanitizeHref(value: string | null | undefined): string | null {
	if (!value) return null;
	const raw = unwrapNbsp(value).trim();
	if (!raw || raw.length > 2000) return null;
	if (/^(javascript|data|vbscript):/i.test(raw)) return null;
	let href = raw;
	if (EMAIL_HREF.test(href) && !/^(mailto|https?):/i.test(href)) {
		href = `mailto:${href}`;
	} else if (/^www\./i.test(href)) {
		href = `https://${href}`;
	} else if (
		!/^(https?:|mailto:)/i.test(href) &&
		/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}([/:?#].*)?$/i.test(href)
	) {
		href = `https://${href}`;
	}
	try {
		const url = new URL(href);
		if (url.protocol === "https:" || url.protocol === "http:") return url.href;
		if (url.protocol === "mailto:") {
			const addr = decodeURIComponent(url.pathname || "").split("?")[0];
			return EMAIL_HREF.test(addr) ? `mailto:${addr}` : null;
		}
	} catch {
		return null;
	}
	return null;
}

export function parseFontSize(value: string | null | undefined): number | null {
	if (!value) return null;
	const px = /^(\d+(?:\.\d+)?)px$/i.exec(value.trim());
	if (!px) return null;
	const size = Math.round(Number(px[1]));
	if (!Number.isFinite(size)) return null;
	return Math.min(MAX_SIZE, Math.max(MIN_SIZE, size));
}

export function marksFromElement(el: HTMLElement): FormatMarks {
	const tag = el.tagName;
	const marks: FormatMarks = {};
	if (tag === "B" || tag === "STRONG") marks.bold = true;
	if (tag === "I" || tag === "EM") marks.italic = true;
	if (tag === "U") marks.underline = true;
	const weight = el.style.fontWeight;
	if (weight === "bold" || Number(weight) >= 600) marks.bold = true;
	if (el.style.fontStyle === "italic") marks.italic = true;
	const decoration = `${el.style.textDecoration} ${el.style.textDecorationLine}`;
	if (/\bunderline\b/i.test(decoration)) marks.underline = true;
	const color = normalizeColor(
		el.style.color || (tag === "FONT" ? el.getAttribute("color") : null),
	);
	if (color) marks.color = color;
	const highlight = normalizeColor(
		el.style.backgroundColor ||
			(tag === "FONT" ? el.getAttribute("bgcolor") : null) ||
			(tag === "MARK" ? "#ffe566" : null),
	);
	if (highlight) marks.highlight = highlight;
	const fontSize = parseFontSize(el.style.fontSize);
	if (fontSize) marks.fontSize = fontSize;
	return marks;
}

export function wrapWithMarks(inner: string, marks: FormatMarks) {
	if (!inner) return "";
	let out = inner;
	if (marks.color || marks.fontSize || marks.highlight) {
		const style = [
			marks.color ? `color:${marks.color}` : "",
			marks.fontSize ? `font-size:${marks.fontSize}px` : "",
			marks.highlight ? `background-color:${marks.highlight}` : "",
		]
			.filter(Boolean)
			.join(";");
		out = `<span style="${style}">${out}</span>`;
	}
	if (marks.underline) out = `<u>${out}</u>`;
	if (marks.italic) out = `<i>${out}</i>`;
	if (marks.bold) out = `<b>${out}</b>`;
	if (marks.href) out = `<a href="${escapeHtml(marks.href)}">${out}</a>`;
	return out;
}

export function stripFormatTags(source: string) {
	return tokenizeFormat(source)
		.filter(
			(token): token is { type: "text"; value: string } =>
				token.type === "text",
		)
		.map((token) => token.value)
		.join("");
}

export function formatInlineToEmailHtml(source: string) {
	const stack: Array<{ tag: string; close: string }> = [];
	const out: string[] = [];
	for (const token of tokenizeFormat(source)) {
		if (token.type === "text") {
			out.push(escapeHtml(token.value).replaceAll("\n", "<br>"));
			continue;
		}
		if (token.type === "open") {
			const closeParts: string[] = [];
			if (token.tag === "b" || token.marks.bold) {
				out.push("<b>");
				closeParts.push("</b>");
			}
			if (token.tag === "i" || token.marks.italic) {
				out.push("<i>");
				closeParts.push("</i>");
			}
			if (token.tag === "u" || token.marks.underline) {
				out.push("<u>");
				closeParts.push("</u>");
			}
			if (token.tag === "a" && token.marks.href) {
				const linkColor = token.marks.color || "#24338a";
				out.push(
					`<a href="${escapeHtml(token.marks.href)}" style="color:${linkColor};text-decoration:underline;">`,
				);
				closeParts.push("</a>");
			}
			const style = [
				token.marks.color ? `color:${token.marks.color}` : "",
				token.marks.fontSize ? `font-size:${token.marks.fontSize}px` : "",
				token.marks.highlight
					? `background-color:${token.marks.highlight};mso-highlight:${token.marks.highlight}`
					: "",
			]
				.filter(Boolean)
				.join(";");
			if (style) {
				out.push(`<span style="${style}">`);
				closeParts.push("</span>");
			}
			stack.push({ tag: token.tag, close: closeParts.reverse().join("") });
			continue;
		}
		let index = -1;
		for (let i = stack.length - 1; i >= 0; i -= 1) {
			if (stack[i]?.tag === token.tag) {
				index = i;
				break;
			}
		}
		if (index === -1) continue;
		while (stack.length > index) {
			const frame = stack.pop();
			if (frame?.close) out.push(frame.close);
		}
	}
	while (stack.length) {
		const frame = stack.pop();
		if (frame?.close) out.push(frame.close);
	}
	return out.join("");
}

export function sanitizePastedHtml(html: string) {
	if (typeof DOMParser === "undefined") {
		return stripFormatTags(html);
	}
	const doc = new DOMParser().parseFromString(html, "text/html");
	return serializeFormatNodes(doc.body);
}

export function paintFormattedHtml(root: HTMLElement, html: string) {
	const prepared = escapeBareAngles(html).replace(/\n/g, "<br>");
	if (typeof DOMParser === "undefined") {
		appendPlain(root, html);
		return;
	}
	const doc = new DOMParser().parseFromString(
		`<div>${prepared}</div>`,
		"text/html",
	);
	const container = doc.body.firstElementChild;
	if (!container) {
		appendPlain(root, html);
		return;
	}
	for (const child of [...container.childNodes]) {
		const safe = sanitizeNode(child);
		if (safe) root.appendChild(safe);
	}
}

export function serializeFormatNodes(root: Node) {
	let out = "";
	const walk = (node: Node) => {
		if (node.nodeType === Node.TEXT_NODE) {
			out += escapeHtml(node.textContent ?? "");
			return;
		}
		if (node.nodeType !== Node.ELEMENT_NODE) return;
		const el = node as HTMLElement;
		if (el.tagName === "BR") {
			out += "\n";
			return;
		}
		if (el.tagName === "DIV" || el.tagName === "P") {
			if (out.length && !out.endsWith("\n")) out += "\n";
			const inner = serializeChildren(el);
			out += inner;
			if (!out.endsWith("\n")) out += "\n";
			return;
		}
		if (isFormatTag(el.tagName)) {
			out += wrapWithMarks(
				serializeChildren(el),
				marksFromFormatNode(el),
			);
			return;
		}
		for (const child of el.childNodes) walk(child);
	};
	const serializeChildren = (el: HTMLElement) => {
		const saved = out;
		out = "";
		for (const child of el.childNodes) walk(child);
		const inner = out;
		out = saved;
		return inner;
	};
	for (const child of root.childNodes) walk(child);
	return out.replace(/\n+$/, "");
}

function tokenizeFormat(source: string): FormatToken[] {
	const tokens: FormatToken[] = [];
	let index = 0;
	while (index < source.length) {
		if (source[index] === "<") {
			const slice = source.slice(index);
			const close = FORMAT_CLOSE.exec(slice);
			if (close) {
				tokens.push({ type: "close", tag: normalizeTag(close[1] ?? "span") });
				index += close[0].length;
				continue;
			}
			const open = FORMAT_OPEN.exec(slice);
			if (open) {
				const tag = normalizeTag(open[1] ?? "span");
				const attrs = open[2] ?? "";
				const marks =
					tag === "span" || tag === "a"
						? parseStyleAttr(attrs)
						: {
								bold: tag === "b" ? true : undefined,
								italic: tag === "i" ? true : undefined,
								underline: tag === "u" ? true : undefined,
							};
				if (tag === "a") {
					const href = sanitizeHref(parseHrefAttr(attrs));
					if (href) marks.href = href;
				}
				tokens.push({ type: "open", tag, marks });
				index += open[0].length;
				continue;
			}
			const end = source.indexOf(">", index);
			if (end === -1) {
				tokens.push({ type: "text", value: source.slice(index) });
				break;
			}
			index = end + 1;
			continue;
		}
		if (source[index] === "&") {
			const entity = ENTITY.exec(source.slice(index));
			if (entity) {
				tokens.push({ type: "text", value: decodeEntity(entity[0]) });
				index += entity[0].length;
				continue;
			}
			tokens.push({ type: "text", value: "&" });
			index += 1;
			continue;
		}
		let cut = source.length;
		const nextTag = source.indexOf("<", index);
		const nextEnt = source.indexOf("&", index);
		if (nextTag !== -1) cut = Math.min(cut, nextTag);
		if (nextEnt !== -1) cut = Math.min(cut, nextEnt);
		tokens.push({ type: "text", value: source.slice(index, cut) });
		index = cut;
	}
	return tokens;
}

function parseStyleAttr(attrs: string): FormatMarks {
	const marks: FormatMarks = {};
	const style = /style\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? "";
	for (const part of style.split(";")) {
		const colon = part.indexOf(":");
		if (colon < 0) continue;
		const key = part.slice(0, colon).trim().toLowerCase();
		const value = part.slice(colon + 1).trim();
		if (key === "color") {
			const color = normalizeColor(value);
			if (color) marks.color = color;
		}
		if (
			key === "background-color" ||
			key === "background" ||
			key === "mso-highlight"
		) {
			const highlight = normalizeColor(value);
			if (highlight) marks.highlight = highlight;
		}
		if (key === "font-size") {
			const size = parseFontSize(value);
			if (size) marks.fontSize = size;
		}
		if (key === "font-weight" && (value === "bold" || Number(value) >= 600)) {
			marks.bold = true;
		}
		if (key === "font-style" && value === "italic") marks.italic = true;
		if (
			(key === "text-decoration" || key === "text-decoration-line") &&
			/\bunderline\b/i.test(value)
		) {
			marks.underline = true;
		}
	}
	return marks;
}

function parseHrefAttr(attrs: string) {
	const quoted =
		/href\s*=\s*"([^"]*)"/i.exec(attrs) ?? /href\s*=\s*'([^']*)'/i.exec(attrs);
	return unescapeAttr(quoted?.[1] ?? "");
}

function unescapeAttr(value: string) {
	return value
		.replaceAll("&amp;", "&")
		.replaceAll("&quot;", '"')
		.replaceAll("&#39;", "'")
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">");
}

function marksFromFormatNode(el: HTMLElement): FormatMarks {
	const marks = marksFromElement(el);
	if (el.tagName === "A") {
		const href = sanitizeHref(el.getAttribute("href"));
		if (href) marks.href = href;
	}
	return marks;
}

function normalizeTag(tag: string): FormatTag {
	const lower = tag.toLowerCase();
	if (lower === "strong" || lower === "b") return "b";
	if (lower === "em" || lower === "i") return "i";
	if (lower === "u") return "u";
	if (lower === "a") return "a";
	return "span";
}

function isFormatTag(tag: string) {
	return /^(B|STRONG|I|EM|U|SPAN|FONT|MARK|A)$/.test(tag);
}

function sanitizeNode(node: Node): Node | null {
	if (node.nodeType === Node.TEXT_NODE) {
		return document.createTextNode(unwrapNbsp(node.textContent ?? ""));
	}
	if (node.nodeType !== Node.ELEMENT_NODE) return null;
	const el = node as HTMLElement;
	if (el.tagName === "BR") return document.createElement("br");
	if (el.tagName === "A") {
		const href = sanitizeHref(el.getAttribute("href"));
		if (!href) {
			const frag = document.createDocumentFragment();
			for (const child of el.childNodes) {
				const safe = sanitizeNode(child);
				if (safe) frag.appendChild(safe);
			}
			return frag.childNodes.length ? frag : null;
		}
		const next = document.createElement("a");
		next.href = href;
		next.style.color = "#24338a";
		next.style.textDecoration = "underline";
		const marks = marksFromElement(el);
		if (marks.color) next.style.color = marks.color;
		if (marks.highlight) next.style.backgroundColor = marks.highlight;
		if (marks.fontSize) next.style.fontSize = `${marks.fontSize}px`;
		for (const child of el.childNodes) {
			const safe = sanitizeNode(child);
			if (safe) next.appendChild(safe);
		}
		return next;
	}
	if (!isFormatTag(el.tagName)) {
		const frag = document.createDocumentFragment();
		for (const child of el.childNodes) {
			const safe = sanitizeNode(child);
			if (safe) frag.appendChild(safe);
		}
		return frag.childNodes.length ? frag : null;
	}
	const marks = marksFromElement(el);
	const next = document.createElement(
		el.tagName === "STRONG"
			? "b"
			: el.tagName === "EM"
				? "i"
				: el.tagName === "FONT" || el.tagName === "MARK"
					? "span"
					: el.tagName.toLowerCase(),
	);
	if (marks.color) next.style.color = marks.color;
	if (marks.highlight) next.style.backgroundColor = marks.highlight;
	if (marks.fontSize) next.style.fontSize = `${marks.fontSize}px`;
	if (el.tagName === "SPAN" || el.tagName === "FONT") {
		if (marks.bold) next.style.fontWeight = "700";
		if (marks.italic) next.style.fontStyle = "italic";
		if (marks.underline) next.style.textDecoration = "underline";
	}
	for (const child of el.childNodes) {
		const safe = sanitizeNode(child);
		if (safe) next.appendChild(safe);
	}
	return next;
}

function escapeBareAngles(value: string) {
	return value.replace(/</g, (match, offset, whole: string) => {
		const rest = whole.slice(offset);
		if (
			FORMAT_OPEN.test(rest) ||
			FORMAT_CLOSE.test(rest) ||
			/^<br\s*\/?>/i.test(rest)
		) {
			return match;
		}
		return "&lt;";
	});
}

function appendPlain(root: HTMLElement, value: string) {
	const lines = value.split("\n");
	for (let index = 0; index < lines.length; index += 1) {
		if (index > 0) root.appendChild(document.createElement("br"));
		if (lines[index])
			root.appendChild(document.createTextNode(unwrapNbsp(lines[index])));
	}
}

function decodeEntity(value: string) {
	switch (value.toLowerCase()) {
		case "&amp;":
			return "&";
		case "&lt;":
			return "<";
		case "&gt;":
			return ">";
		case "&quot;":
			return '"';
		case "&#39;":
		case "&#x27;":
			return "'";
		case "&nbsp;":
		case "&#160;":
			return " ";
		default:
			return value;
	}
}
