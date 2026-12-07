import { createFileRoute } from "@tanstack/react-router";
import { EmpTreeScreen } from "#/components/emp-tree-screen";

export const Route = createFileRoute("/emp-tree")({
	component: EmpTreeScreen,
});
