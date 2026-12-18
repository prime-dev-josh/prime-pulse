export type BodyMedia = {
	id: string;
	name: string;
	mime: string;
	src: string;
};

export type BodyBlock =
	| { type: "text"; key: string; value: string }
	| {
			type: "image";
			key: string;
			alt: string;
			src: string;
			token: string;
			width?: number;
			height?: number;
			mime?: string;
	  };

export const EMAIL_CARD_WIDTH = 630;
export const EMAIL_GUTTER_PX = 26;
/** Text column inside the card. Images stop at this same width. */
export const EMAIL_BODY_WIDTH = EMAIL_CARD_WIDTH - EMAIL_GUTTER_PX * 2;
export const DEFAULT_BODY_IMAGE_WIDTH = 240;
export const MIN_BODY_IMAGE_WIDTH = 80;
export const MAX_BODY_IMAGE_WIDTH = EMAIL_BODY_WIDTH;

export const MAX_BODY_IMAGE_BYTES = 1_500_000;
export const BODY_IMAGE_ACCEPT = "image/gif,image/png,image/jpeg,image/webp";

const ALLOWED_MIME = new Set([
	"image/gif",
	"image/png",
	"image/jpeg",
	"image/webp",
]);

const IMAGE_MARKDOWN = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+=(\d+)x(\d*)?)?\)/g;
const MEDIA_SRC =
	/^media:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const HTTP_SRC = /^https?:\/\//i;
const DATA_IMAGE_SRC = /^data:image\/(gif|png|jpe?g|webp);base64,/i;

export function isAllowedImageUrl(value: string) {
	try {
		const parsed = new URL(value.trim());
		return parsed.protocol === "https:" || parsed.protocol === "http:";
	} catch {
		return false;
	}
}

export function clampImageWidth(width: number) {
	if (!Number.isFinite(width)) return DEFAULT_BODY_IMAGE_WIDTH;
	return Math.min(
		MAX_BODY_IMAGE_WIDTH,
		Math.max(MIN_BODY_IMAGE_WIDTH, Math.round(width)),
	);
}

export function imageHeightForWidth(
	width: number,
	naturalWidth: number,
	naturalHeight: number,
) {
	if (!naturalWidth || !naturalHeight) return undefined;
	return Math.max(1, Math.round((width * naturalHeight) / naturalWidth));
}

export function imageMarkdown(
	alt: string,
	src: string,
	width?: number,
	height?: number,
) {
	const safeAlt = alt.replace(/[[\]]/g, "").trim() || "image";
	if (width && Number.isFinite(width)) {
		const safeHeight =
			height && Number.isFinite(height) && height > 0 ? Math.round(height) : "";
		return `![${safeAlt}](${src} =${clampImageWidth(width)}x${safeHeight})`;
	}
	return `![${safeAlt}](${src})`;
}

export function mediaSrc(id: string) {
	return `media:${id}`;
}

export function referencedMediaIds(body: string) {
	const ids = new Set<string>();
	for (const match of body.matchAll(IMAGE_MARKDOWN)) {
		const id = MEDIA_SRC.exec(match[2] ?? "")?.[1];
		if (id) ids.add(id.toLowerCase());
	}
	return ids;
}

export function pruneBodyMedia(body: string, media: BodyMedia[]) {
	const used = referencedMediaIds(body);
	return media.filter((item) => used.has(item.id.toLowerCase()));
}

export function resolveImageSrc(raw: string, media: BodyMedia[]) {
	const trimmed = raw.trim();
	const mediaId = MEDIA_SRC.exec(trimmed)?.[1]?.toLowerCase();
	if (mediaId) {
		return media.find((item) => item.id.toLowerCase() === mediaId) ?? null;
	}
	if (HTTP_SRC.test(trimmed) || DATA_IMAGE_SRC.test(trimmed)) {
		return { id: "", name: "", mime: mimeFromSrc(trimmed), src: trimmed };
	}
	return null;
}

export function splitEmailBody(
	text: string,
	media: BodyMedia[] = [],
): BodyBlock[] {
	const blocks: BodyBlock[] = [];
	let last = 0;
	for (const match of text.matchAll(IMAGE_MARKDOWN)) {
		const index = match.index ?? 0;
		if (index > last) {
			blocks.push({
				type: "text",
				key: `t-${last}`,
				value: text.slice(last, index),
			});
		}
		const resolved = resolveImageSrc(match[2] ?? "", media);
		if (resolved?.src) {
			const width = Number(match[3]);
			const height = Number(match[4]);
			blocks.push({
				type: "image",
				key: `i-${index}`,
				alt: match[1] || resolved.name || "image",
				src: resolved.src,
				token: match[2] ?? resolved.src,
				width:
					Number.isFinite(width) && width > 0
						? clampImageWidth(width)
						: undefined,
				height:
					Number.isFinite(height) && height > 0
						? Math.round(height)
						: undefined,
				mime: resolved.mime,
			});
		} else {
			blocks.push({ type: "text", key: `t-${index}`, value: match[0] });
		}
		last = index + match[0].length;
	}
	if (last < text.length) {
		blocks.push({
			type: "text",
			key: `t-${last}`,
			value: text.slice(last),
		});
	}
	return blocks.length ? blocks : [{ type: "text", key: "t-0", value: text }];
}

export function insertSnippet(
	current: string,
	snippet: string,
	range?: { start: number; end: number },
) {
	const start = range?.start ?? current.length;
	const end = range?.end ?? current.length;
	const before = current.slice(0, start);
	const after = current.slice(end);
	const leftPad = before.length === 0 || before.endsWith("\n") ? "" : "\n";
	const rightPad = after.startsWith("\n") || after.length === 0 ? "" : "\n";
	const next = `${before}${leftPad}${snippet}${rightPad}${after}`;
	const caret = (before + leftPad + snippet).length;
	return { next, caret };
}

export async function readBodyImageFile(file: File): Promise<BodyMedia> {
	if (!ALLOWED_MIME.has(file.type)) {
		throw new Error("Use a GIF, PNG, JPEG, or WebP");
	}
	if (file.size > MAX_BODY_IMAGE_BYTES) {
		throw new Error("Keep images and GIFs under 1.5 MB");
	}
	const src = await readAsDataUrl(file);
	if (!DATA_IMAGE_SRC.test(src)) {
		throw new Error("Could not read that file");
	}
	return {
		id: crypto.randomUUID(),
		name: displayName(file.name),
		mime: file.type,
		src,
	};
}

function displayName(fileName: string) {
	const base = fileName.replace(/\.[^.]+$/, "").trim();
	return base || "image";
}

function mimeFromSrc(src: string) {
	const data = /^data:(image\/[a-z0-9.+-]+);/i.exec(src)?.[1];
	if (data) return data;
	if (/\.gif(?:$|[?#])/i.test(src)) return "image/gif";
	if (/\.webp(?:$|[?#])/i.test(src)) return "image/webp";
	if (/\.png(?:$|[?#])/i.test(src)) return "image/png";
	if (/\.jpe?g(?:$|[?#])/i.test(src)) return "image/jpeg";
	return "";
}

function readAsDataUrl(file: File) {
	return new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result ?? ""));
		reader.onerror = () => reject(new Error("Could not read that file"));
		reader.readAsDataURL(file);
	});
}
