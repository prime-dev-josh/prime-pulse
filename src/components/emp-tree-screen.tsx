import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { AppShell } from "#/components/app-shell";
import { Card } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import {
	LoadingRegion,
	Skeleton,
	SkeletonText,
} from "#/components/ui/skeleton";
import type { HierarchyPerson } from "#/lib/hierarchy";
import { cn } from "#/lib/utils";
import { getEmployeeHierarchy } from "#/server/functions";

function matches(person: HierarchyPerson, query: string) {
	const haystack = `${person.displayName} ${person.email ?? ""}`.toLowerCase();
	return haystack.includes(query);
}

function filterTree(
	person: HierarchyPerson,
	query: string,
): HierarchyPerson | null {
	const children = person.children
		.map((child) => filterTree(child, query))
		.filter((child): child is HierarchyPerson => child != null);
	if (matches(person, query) || children.length) {
		return { ...person, children };
	}
	return null;
}

function RoleBadge({
	children,
	tone,
}: {
	children: string;
	tone: "ceo" | "leader";
}) {
	return (
		<span
			className={cn(
				"inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
				tone === "ceo"
					? "bg-[var(--brand-indigo)] text-white"
					: "bg-[var(--prime-cta-bg)] text-[var(--prime-cta-fg)]",
			)}
		>
			{children}
		</span>
	);
}

function PersonBranch({
	person,
	depth,
	forceOpen,
}: {
	person: HierarchyPerson;
	depth: number;
	forceOpen: boolean;
}) {
	const hasChildren = person.children.length > 0;
	const [open, setOpen] = useState(forceOpen || depth < 2);
	return (
		<details
			open={open}
			className={cn(depth > 0 && "ml-4 border-l border-border pl-3")}
		>
			<summary
				onClick={(event) => {
					event.preventDefault();
					setOpen((current) => !current);
				}}
				className={cn(
					"cursor-pointer list-none rounded-lg px-2 py-2 marker:content-none [&::-webkit-details-marker]:hidden",
					hasChildren && "hover:bg-secondary",
				)}
			>
				<div className="flex flex-wrap items-center gap-2">
					<p className="text-sm font-semibold text-card-foreground">
						{person.displayName}
					</p>
					{person.isCeo ? <RoleBadge tone="ceo">CEO</RoleBadge> : null}
					{person.isBlLeader ? (
						<RoleBadge tone="leader">BL Leader</RoleBadge>
					) : null}
					{hasChildren ? (
						<span className="text-xs text-muted-foreground">
							{person.children.length} direct
						</span>
					) : null}
				</div>
				<p className="mt-0.5 text-xs leading-5 text-muted-foreground">
					{person.isCeo
						? "CEO only. People may report here, and this person is still not a manager or supervisor."
						: person.isBlLeader
							? "BL Leader because reports-to is the CEO. No manager or supervisor above that."
							: `Manager: ${person.managerName ?? "—"} · Supervisor: ${person.supervisorName ?? "—"}`}
					{person.reportsToName ? ` · Reports to: ${person.reportsToName}` : ""}
				</p>
			</summary>
			{hasChildren ? (
				<div className="mt-1 space-y-1">
					{person.children.map((child) => (
						<PersonBranch
							key={child.associateOID}
							person={child}
							depth={depth + 1}
							forceOpen={forceOpen}
						/>
					))}
				</div>
			) : null}
		</details>
	);
}

export function EmpTreeScreen() {
	const hierarchy = useQuery({
		queryKey: ["employee-hierarchy"],
		queryFn: () => getEmployeeHierarchy(),
		retry: false,
	});
	const [query, setQuery] = useState("");
	const needle = query.trim().toLowerCase();
	const view = useMemo(() => {
		const data = hierarchy.data;
		if (!data || !needle) return data ?? null;
		return {
			...data,
			ceo: data.ceo ? filterTree(data.ceo, needle) : null,
			unattached: data.unattached
				.map((person) => filterTree(person, needle))
				.filter((person): person is HierarchyPerson => person != null),
		};
	}, [hierarchy.data, needle]);

	return (
		<AppShell
			heading="Employee tree"
			title="One level up is the manager. Two levels up is the supervisor. Kurt is only the CEO. A BL Leader is someone who reports directly to him."
		>
			<div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
				<Card className="shrink-0 space-y-3 p-4 text-sm shadow-sm">
					<p>
						Employee A reports to Employee B, so B is A’s manager. B reports to
						Employee C, so C is B’s manager and A’s supervisor. If that person
						is Kurt, the role stays CEO and is not also manager or supervisor.
					</p>
					<p>
						Matched CEO email:{" "}
						{hierarchy.data?.ceoEmail ?? "kbergman@primeeng.com"}
						{hierarchy.data
							? ` · ${hierarchy.data.counts.people} active employees · ${hierarchy.data.counts.blLeaders} BL Leaders · ${hierarchy.data.counts.inTree} in Kurt’s tree`
							: ""}
					</p>
					<Input
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder="Find a name or email"
						aria-label="Find a name or email"
						className="bg-card"
					/>
				</Card>
				<Card className="min-h-0 flex-1 overflow-auto p-3 shadow-sm">
					{hierarchy.isPending ? (
						<LoadingRegion label="Loading employees" className="space-y-3 p-2">
							{["a", "b", "c", "d", "e", "f"].map((key, index) => (
								<div
									key={key}
									className="flex items-center gap-3"
									style={{ paddingLeft: `${(index % 3) * 1.25}rem` }}
								>
									<Skeleton className="size-8 rounded-full" />
									<SkeletonText className="flex-1" lines={2} />
								</div>
							))}
						</LoadingRegion>
					) : hierarchy.isError ? (
						<p className="p-2 text-sm text-destructive">
							{hierarchy.error instanceof Error
								? hierarchy.error.message
								: "Could not load employees"}
						</p>
					) : view ? (
						<div className="space-y-4">
							{view.ceo ? (
								<PersonBranch
									key={`${view.ceo.associateOID}-${needle}`}
									person={view.ceo}
									depth={0}
									forceOpen={needle.length > 0}
								/>
							) : hierarchy.data?.ceo ? (
								<p className="p-2 text-sm text-muted-foreground">
									No one in Kurt’s tree matches that search.
								</p>
							) : (
								<p className="p-2 text-sm text-muted-foreground">
									No active employee uses {hierarchy.data?.ceoEmail}. BL Leader
									and the CEO exception need that match.
								</p>
							)}
							{view.unattached.length ? (
								<section className="border-t border-border pt-3">
									<h2 className="px-2 text-sm font-semibold text-card-foreground">
										Not under the CEO
									</h2>
									<p className="px-2 pb-2 text-xs text-muted-foreground">
										These active employees do not connect to Kurt through
										reports-to.
									</p>
									{view.unattached.map((person) => (
										<PersonBranch
											key={`${person.associateOID}-${needle}`}
											person={person}
											depth={0}
											forceOpen={needle.length > 0}
										/>
									))}
								</section>
							) : null}
						</div>
					) : null}
				</Card>
			</div>
		</AppShell>
	);
}
