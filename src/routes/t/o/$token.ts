import { createFileRoute } from "@tanstack/react-router";
import { TRACKING_PIXEL_BASE64, trackingToken } from "#/lib/email-tracking";
import { allowTrackingHit, trackingClientIp } from "#/lib/tracking-rate-limit";

// Azure App Service Easy Auth must exclude /t/* or mailbox image loads never reach this route.

function pixel() {
	return new Response(Buffer.from(TRACKING_PIXEL_BASE64, "base64"), {
		headers: {
			"content-type": "image/gif",
			"cache-control": "no-store, no-cache, must-revalidate, private",
		},
	});
}

export const Route = createFileRoute("/t/o/$token")({
	server: {
		handlers: {
			GET: async ({ params, request }) => {
				if (!allowTrackingHit(trackingClientIp(request))) return pixel();
				if (trackingToken(params.token)) {
					try {
						const { recordEmailOpen } = await import("#/server/emailTracking");
						await recordEmailOpen(params.token);
					} catch {
						/* Still return the pixel. */
					}
				}
				return pixel();
			},
		},
	},
});
