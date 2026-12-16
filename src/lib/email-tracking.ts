/** 1×1 transparent GIF. The response finishes immediately; it is not a dwell timer. */
export const TRACKING_PIXEL_BASE64 =
	"R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export function trackingOrigin() {
	return (process.env.PUBLIC_APP_ORIGIN ?? "").trim().replace(/\/$/, "");
}

export function trackingToken(value: string) {
	const token = value
		.replace(/\.gif$/i, "")
		.trim()
		.toLowerCase();
	return /^[a-f0-9]{48,64}$/.test(token) ? token : null;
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

export function instrumentEmailHtml(
	html: string,
	origin: string,
	token: string,
) {
	const base = origin.replace(/\/$/, "");
	const linked = html.replace(
		/href\s*=\s*(["'])(https?:\/\/[^"']+)\1/gi,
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
