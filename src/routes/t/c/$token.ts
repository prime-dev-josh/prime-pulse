import { createFileRoute } from "@tanstack/react-router";
import { allowTrackingHit, trackingClientIp } from "#/lib/tracking-rate-limit";

// Azure App Service Easy Auth must exclude /t/* or mailbox link clicks never reach this route.

export const Route = createFileRoute("/t/c/$token")({
	server: {
		handlers: {
			GET: async ({ params, request }) => {
				if (!allowTrackingHit(trackingClientIp(request))) {
					return new Response("Too many tracking requests.", { status: 429 });
				}
				try {
					const { resolveTrackedClick } = await import(
						"#/server/emailTracking"
					);
					const target = await resolveTrackedClick(
						params.token,
						new URL(request.url).searchParams.get("u"),
					);
					if (!target) {
						return new Response("That link is not valid.", { status: 400 });
					}
					return new Response(null, {
						status: 302,
						headers: { location: target },
					});
				} catch {
					return new Response("That link is not valid.", { status: 400 });
				}
			},
		},
	},
});
