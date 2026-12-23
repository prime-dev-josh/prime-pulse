/** 1×1 transparent GIF. The response finishes immediately; it is not a dwell timer. */
export const TRACKING_PIXEL_BASE64 =
	"R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
/** Opens and clicks stop writing after this many days from queue time. */
export const TRACKING_TTL_DAYS = 90;

export function trackingExpired(queuedAt: unknown, now = Date.now()) {
	const stamp =
		queuedAt instanceof Date
			? queuedAt.getTime()
			: Date.parse(String(queuedAt ?? ""));
	if (!Number.isFinite(stamp)) return true;
	return now - stamp > TRACKING_TTL_DAYS * 24 * 60 * 60 * 1000;
}

export function trackingOrigin() {
	return (process.env.PUBLIC_APP_ORIGIN ?? "").trim().replace(/\/$/, "");
}

export function trackingToken(value: string) {
	const token = value
		.replace(/\.gif$/i, "")
		.trim()
		.toLowerCase();
	return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

export function safeClickTarget(value: string | null) {
	if (!value) return null;
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return null;
	if (url.username || url.password) return null;
	const href = url.toString();
	if (href.length > 2000) return null;
	return href;
}

function emailHrefPattern() {
	return /href\s*=\s*(["'])(https?:\/\/[^"']+)\1/gi;
}

/** Original http(s) addresses from the rendered note, normalized the same way click tracking stores them. */
export function trackableClickTargets(html: string) {
	const urls: string[] = [];
	const seen = new Set<string>();
	for (const match of html.matchAll(emailHrefPattern())) {
		const raw = match[2] ?? "";
		if (raw.includes("/t/c/")) continue;
		const target = safeClickTarget(raw);
		if (!target || seen.has(target)) continue;
		seen.add(target);
		urls.push(target);
	}
	return urls;
}

export function instrumentEmailHtml(
	html: string,
	origin: string,
	token: string,
) {
	const base = origin.replace(/\/$/, "");
	const linked = html.replace(
		emailHrefPattern(),
		(_match, quote: string, url: string) => {
			if (url.includes("/t/c/")) return `href=${quote}${url}${quote}`;
			const tracked = `${base}/t/c/${token}?u=${encodeURIComponent(url)}`;
			return `href=${quote}${tracked}${quote}`;
		},
	);
	// No ".gif" suffix: this server 404s extension URLs before the route runs.
	// The response is still image/gif.
	const pixel = `<img src="${base}/t/o/${token}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`;
	if (/<\/body>/i.test(linked)) {
		return linked.replace(/<\/body>/i, `${pixel}</body>`);
	}
	return `${linked}${pixel}`;
}
