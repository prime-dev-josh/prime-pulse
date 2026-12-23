const WINDOW_MS = 60_000;
const MAX_HITS = 300;
const MAX_KEYS = 10_000;

const hits = new Map<string, number[]>();

function prune(now: number) {
	if (hits.size < MAX_KEYS) return;
	for (const [key, times] of hits) {
		const recent = times.filter((stamp) => now - stamp < WINDOW_MS);
		if (recent.length) hits.set(key, recent);
		else hits.delete(key);
	}
}

/** Caps unauthenticated /t/* traffic per client address. Mailbox proxies share IPs, so the ceiling stays high. */
export function allowTrackingHit(ip: string, now = Date.now()) {
	prune(now);
	const recent = (hits.get(ip) ?? []).filter(
		(stamp) => now - stamp < WINDOW_MS,
	);
	if (recent.length >= MAX_HITS) {
		hits.set(ip, recent);
		return false;
	}
	recent.push(now);
	hits.set(ip, recent);
	return true;
}

export function trackingClientIp(request: Request) {
	const forwarded = request.headers
		.get("x-forwarded-for")
		?.split(",")[0]
		?.trim();
	const real = request.headers.get("x-real-ip")?.trim();
	return forwarded || real || "unknown";
}
