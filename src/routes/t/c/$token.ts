import { createFileRoute } from "@tanstack/react-router";
import { safeClickTarget } from "#/lib/email-tracking";

// Azure App Service Easy Auth must exclude /t/* or mailbox link clicks never reach this route.

export const Route = createFileRoute("/t/c/$token")({
	server: {
		handlers: {
			GET: async ({ params, request }) => {
				const target = safeClickTarget(
					new URL(request.url).searchParams.get("u"),
				);
				if (!target) {
					return new Response("That link is not valid.", { status: 400 });
				}
				try {
					const { recordEmailClick } = await import("#/server/emailTracking");
					await recordEmailClick(params.token, target);
				} catch {
					/* Still send the reader to the original address. */
				}
				return new Response(null, {
					status: 302,
					headers: { location: target },
				});
			},
		},
	},
});
