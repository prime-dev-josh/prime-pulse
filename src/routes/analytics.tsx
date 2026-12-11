import { createFileRoute } from "@tanstack/react-router";
import { AnalyticsScreen } from "#/components/analytics-screen";

export const Route = createFileRoute("/analytics")({
	component: AnalyticsScreen,
});
