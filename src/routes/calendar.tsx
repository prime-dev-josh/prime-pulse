import { createFileRoute } from "@tanstack/react-router";
import { CalendarScreen } from "#/components/calendar-screen";

type CalendarSearch = {
	date?: string;
};

export const Route = createFileRoute("/calendar")({
	validateSearch: (search: Record<string, unknown>): CalendarSearch => {
		const date = search.date;
		if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
			return { date };
		}
		return {};
	},
	component: function CalendarRoute() {
		const { date } = Route.useSearch();
		return <CalendarScreen initialDate={date} />;
	},
});
