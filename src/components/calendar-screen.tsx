import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ArrowDownAZ,
	ArrowDownWideNarrow,
	ArrowUpAZ,
	ArrowUpNarrowWide,
	Eye,
	Undo2,
	UserMinus,
	Users,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "#/components/app-shell";
import { EmailPreviewDialog } from "#/components/email-preview-dialog";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import {
	LoadingRegion,
	MONTH_SLOTS,
	Skeleton,
	SkeletonCard,
	WEEKDAY_SLOTS,
} from "#/components/ui/skeleton";
import { UpcomingCalendar } from "#/components/upcoming-calendar";
import { formatDate, formatSendAt } from "#/lib/dates";
import { todayIso } from "#/lib/schedule";
import { actionErrorMessage, toastAction, toastError } from "#/lib/toast";
import type {
	SkippedNote,
	TemplateKind,
	UpcomingPerson,
	UpcomingSend,
} from "#/lib/types";
import { MILESTONE_BADGE, TEMPLATE_KIND_COPY } from "#/lib/types";
import { cn } from "#/lib/utils";
import { getUpcoming, skipPerson, undoSkip } from "#/server/functions";

const filters: Array<{
	id: "all" | TemplateKind;
	label: string;
}> = [
	{ id: "all", label: "All" },
	{ id: "employee_day_of", label: "Employee" },
	{ id: "manager_monthly", label: "Manager" },
	{ id: "bll_monthly", label: "BL Leader" },
	{ id: "location_monthly", label: "Location" },
	{ id: "ceo_anniversary", label: "CEO" },
	{ id: "new_hire_weekly", label: "New Hires" },
];

function csvCell(value: string) {
	if (/[",\r\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
	return value;
}

function downloadCsv(rows: UpcomingSend[]) {
	const header = [
		"Send date",
		"Time",
		"Template",
		"Kind",
		"Recipient",
		"Emails",
		"Summary",
	];
	const lines = [
		header,
		...rows.map((send) => [
			send.sendDate,
			formatSendAt(send.sendAt),
			send.templateName,
			TEMPLATE_KIND_COPY[send.kind].label,
			send.recipientName,
			send.recipientEmails.join("; "),
			send.summary,
		]),
	];
	const csv = lines.map((line) => line.map(csvCell).join(",")).join("\r\n");
	const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = "prime-pulse-calendar.csv";
	anchor.click();
	URL.revokeObjectURL(url);
}

function matchesKind(
	kind: (typeof filters)[number]["id"],
	sendKind: TemplateKind,
) {
	if (kind === "all") return true;
	if (kind === "ceo_anniversary") {
		return sendKind === "ceo_anniversary" || sendKind === "ceo_bll_birthday";
	}
	return sendKind === kind;
}

export function CalendarScreen({ initialDate }: { initialDate?: string }) {
	const queryClient = useQueryClient();
	const upcoming = useQuery({
		queryKey: ["calendar"],
		queryFn: () => getUpcoming(),
		retry: false,
	});
	const [search, setSearch] = useState("");
	const [kind, setKind] = useState<(typeof filters)[number]["id"]>("all");
	const [peopleId, setPeopleId] = useState<string | null>(null);
	const [preview, setPreview] = useState<UpcomingSend | null>(null);
	const [selectedDay, setSelectedDay] = useState(initialDate ?? todayIso());
	const today = upcoming.data?.today ?? todayIso();

	useEffect(() => {
		if (initialDate) setSelectedDay(initialDate);
	}, [initialDate]);

	const rows = useMemo(() => {
		const query = search.trim().toLowerCase();
		return (upcoming.data?.sends ?? []).filter((send) => {
			if (!matchesKind(kind, send.kind)) return false;
			if (!query) return true;
			return (
				send.templateName.toLowerCase().includes(query) ||
				send.recipientName.toLowerCase().includes(query) ||
				send.subjectPreview.toLowerCase().includes(query) ||
				send.employees.some((person) =>
					person.displayName.toLowerCase().includes(query),
				)
			);
		});
	}, [kind, search, upcoming.data]);

	const skipped = useMemo(() => {
		const query = search.trim().toLowerCase();
		return (upcoming.data?.skipped ?? []).filter((note) => {
			if (!matchesKind(kind, note.kind)) return false;
			if (note.sendDate !== selectedDay) return false;
			if (!query) return true;
			return (
				note.templateName.toLowerCase().includes(query) ||
				note.displayName.toLowerCase().includes(query)
			);
		});
	}, [kind, search, selectedDay, upcoming.data]);

	const exportRows = rows.filter((send) => send.sendDate === selectedDay);
	const peopleSend =
		(upcoming.data?.sends ?? []).find((send) => send.id === peopleId) ?? null;

	const skip = useMutation({
		mutationFn: (input: {
			templateId: number;
			associateOID: string;
			milestoneType: UpcomingPerson["milestoneType"];
			milestoneDate: string;
			displayName: string;
		}) =>
			skipPerson({
				data: {
					templateId: input.templateId,
					associateOID: input.associateOID,
					milestoneType: input.milestoneType,
					milestoneDate: input.milestoneDate,
				},
			}),
		onSuccess: async (_, { displayName }) => {
			toastAction(`Skipped ${displayName} for this send.`);
			await queryClient.invalidateQueries({ queryKey: ["calendar"] });
		},
		onError: (error) => {
			toastError(actionErrorMessage(error, "Could not skip this person"));
		},
	});
	const restore = useMutation({
		mutationFn: (note: SkippedNote) =>
			undoSkip({
				data: {
					templateId: note.templateId,
					associateOID: note.associateOID,
					milestoneType: note.milestoneType,
					milestoneDate: note.milestoneDate,
				},
			}),
		onSuccess: async (_, note) => {
			toastAction(`Restored ${note.displayName} to the calendar.`);
			await queryClient.invalidateQueries({ queryKey: ["calendar"] });
		},
		onError: (error) => {
			toastError(actionErrorMessage(error, "Could not restore this person"));
		},
	});

	function skipEmployee(send: UpcomingSend, person: UpcomingPerson) {
		skip.mutate({
			templateId: send.templateId,
			associateOID: person.associateOID,
			milestoneType: person.milestoneType,
			milestoneDate: person.date.slice(0, 10),
			displayName: person.displayName,
		});
	}

	return (
		<AppShell
			heading="Calendar"
			title="Who would get a note over the next 3 months from the templates that are turned on. Nothing is sent from this screen."
		>
			<section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
				<div className="flex shrink-0 flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center">
					<Input
						value={search}
						onChange={(event) => setSearch(event.target.value)}
						placeholder="Search person, manager, or template"
						aria-label="Search calendar sends"
						className="bg-card"
					/>
					<select
						value={kind}
						onChange={(event) =>
							setKind(event.target.value as (typeof filters)[number]["id"])
						}
						aria-label="Filter by template kind"
						className="h-9 w-full shrink-0 rounded-md border border-input bg-card px-3 text-sm text-foreground sm:w-44"
					>
						{filters.map((filter) => (
							<option key={filter.id} value={filter.id}>
								{filter.label}
							</option>
						))}
					</select>
					<Button
						type="button"
						variant="outline"
						className="shrink-0"
						disabled={!upcoming.data}
						onClick={() => {
							downloadCsv(exportRows);
							toastAction(
								exportRows.length
									? `Downloaded ${exportRows.length} row${exportRows.length === 1 ? "" : "s"}.`
									: "Nothing to download for this view.",
							);
						}}
					>
						Download
					</Button>
				</div>
				{upcoming.isPending ? (
					<LoadingRegion
						label="Loading calendar notes"
						className="flex min-h-0 flex-1 flex-col overflow-hidden"
					>
						<div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
							<Skeleton className="size-9 rounded-md" />
							<Skeleton className="h-4 w-36" />
							<Skeleton className="size-9 rounded-md" />
							<div className="ml-auto flex gap-2">
								<Skeleton className="h-7 w-20 rounded-full" />
								<Skeleton className="h-7 w-24 rounded-full" />
								<Skeleton className="h-7 w-20 rounded-full" />
							</div>
						</div>
						<div className="min-h-0 flex-[1.3] overflow-hidden p-3">
							<div className="grid h-full min-h-[28rem] grid-cols-7 grid-rows-[auto_repeat(6,minmax(0,1fr))] gap-1">
								{WEEKDAY_SLOTS.map((slot) => (
									<Skeleton key={slot} className="h-4 w-8" />
								))}
								{MONTH_SLOTS.map((slot) => (
									<Skeleton key={slot} className="min-h-12 rounded-lg" />
								))}
							</div>
						</div>
						<div className="space-y-2 border-t border-border p-4">
							{["a", "b", "c"].map((key) => (
								<SkeletonCard key={key} className="p-3">
									<div className="flex items-center gap-3">
										<Skeleton className="h-4 w-40" />
										<Skeleton className="h-4 w-32" />
										<Skeleton className="ml-auto h-8 w-16" />
									</div>
								</SkeletonCard>
							))}
						</div>
					</LoadingRegion>
				) : null}
				{upcoming.isError ? (
					<div className="space-y-3 p-6">
						<p className="text-sm text-destructive" role="alert">
							{upcoming.error instanceof Error
								? upcoming.error.message
								: "Could not load calendar notes"}
						</p>
						<Button variant="outline" onClick={() => upcoming.refetch()}>
							Try again
						</Button>
					</div>
				) : null}
				{upcoming.data ? (
					<UpcomingCalendar
						rows={rows}
						today={today}
						focusIso={initialDate}
						onSelect={setSelectedDay}
					>
						{(sends) => (
							<SendTable
								rows={sends}
								skipped={skipped}
								empty="No notes on this day."
								peopleId={peopleId}
								onPeople={(send) => setPeopleId(send.id)}
								onPreview={setPreview}
								onUndo={(note) => restore.mutate(note)}
								busy={skip.isPending || restore.isPending}
							/>
						)}
					</UpcomingCalendar>
				) : null}
			</section>
			<PeopleListDialog
				send={peopleSend}
				busy={skip.isPending || restore.isPending}
				onSkip={skipEmployee}
				onOpenChange={(open) => {
					if (!open) setPeopleId(null);
				}}
			/>
			<EmailPreviewDialog
				send={preview}
				onOpenChange={(open) => {
					if (!open) setPreview(null);
				}}
			/>
		</AppShell>
	);
}

function PeopleListDialog({
	send,
	busy,
	onSkip,
	onOpenChange,
}: {
	send: UpcomingSend | null;
	busy: boolean;
	onSkip: (send: UpcomingSend, person: UpcomingPerson) => void;
	onOpenChange: (open: boolean) => void;
}) {
	const count = send?.employees.length ?? 0;
	const [sort, setSort] = useState<{
		key: "name" | "date";
		dir: "asc" | "desc";
	}>({ key: "date", dir: "asc" });

	const people = useMemo(() => {
		if (!send) return [];
		const next = [...send.employees];
		next.sort((a, b) => {
			const byName = a.displayName.localeCompare(b.displayName);
			const cmp =
				sort.key === "name" ? byName : a.date.localeCompare(b.date) || byName;
			return sort.dir === "asc" ? cmp : -cmp;
		});
		return next;
	}, [send, sort]);

	function choose(key: "name" | "date") {
		setSort((current) =>
			current.key === key
				? { key, dir: current.dir === "asc" ? "desc" : "asc" }
				: { key, dir: "asc" },
		);
	}

	return (
		<Dialog open={send != null} onOpenChange={onOpenChange}>
			<DialogContent className="flex max-h-[min(40rem,calc(100vh-3rem))] flex-col gap-0 overflow-hidden border-border bg-card p-0 sm:max-w-lg sm:rounded-xl">
				<DialogHeader className="shrink-0 space-y-1 border-b border-border px-6 py-4 pr-12 text-left">
					<DialogTitle>People</DialogTitle>
					<DialogDescription>
						{send
							? `${send.templateName} · ${send.recipientName} · ${count} ${count === 1 ? "person" : "people"}`
							: "People on this send."}
					</DialogDescription>
					<fieldset className="m-0 flex gap-1.5 border-0 p-0 pt-3">
						<legend className="sr-only">Sort people</legend>
						<Button
							type="button"
							size="sm"
							variant={sort.key === "name" ? "default" : "outline"}
							aria-pressed={sort.key === "name"}
							aria-label={`Sort by name, ${sort.key === "name" && sort.dir === "desc" ? "descending" : "ascending"}`}
							onClick={() => choose("name")}
							className={cn(
								sort.key === "name" ? null : "text-muted-foreground",
							)}
						>
							{sort.key === "name" && sort.dir === "desc" ? (
								<ArrowDownAZ />
							) : (
								<ArrowUpAZ />
							)}
							Name
						</Button>
						<Button
							type="button"
							size="sm"
							variant={sort.key === "date" ? "default" : "outline"}
							aria-pressed={sort.key === "date"}
							aria-label={`Sort by date, ${sort.key === "date" && sort.dir === "desc" ? "descending" : "ascending"}`}
							onClick={() => choose("date")}
							className={cn(
								sort.key === "date" ? null : "text-muted-foreground",
							)}
						>
							{sort.key === "date" && sort.dir === "desc" ? (
								<ArrowDownWideNarrow />
							) : (
								<ArrowUpNarrowWide />
							)}
							Date
						</Button>
					</fieldset>
				</DialogHeader>
				{send ? (
					<ul className="min-h-0 flex-1 overflow-auto">
						{people.map((person) => (
							<li
								key={`${person.associateOID}-${person.milestoneType}`}
								className="flex items-center gap-3 border-b border-border px-6 py-3 last:border-b-0"
							>
								<div className="min-w-0 flex-1">
									<p className="truncate font-medium text-card-foreground">
										{person.displayName}
									</p>
									<p className="text-xs text-muted-foreground">
										{MILESTONE_BADGE[person.milestoneType].label}
										{person.years != null ? ` · ${person.years} yr` : ""}
										{` · ${formatDate(person.date)}`}
									</p>
								</div>
								<Button
									size="icon"
									variant="outline"
									className="size-8 shrink-0"
									disabled={busy}
									aria-label={`Skip ${person.displayName}`}
									title="Skip"
									onClick={() => onSkip(send, person)}
								>
									<UserMinus />
								</Button>
							</li>
						))}
					</ul>
				) : null}
			</DialogContent>
		</Dialog>
	);
}

function SendTable({
	rows,
	skipped,
	empty,
	peopleId,
	onPeople,
	onPreview,
	onUndo,
	busy,
}: {
	rows: UpcomingSend[];
	skipped: SkippedNote[];
	empty: string;
	peopleId: string | null;
	onPeople: (send: UpcomingSend) => void;
	onPreview: (send: UpcomingSend) => void;
	onUndo: (note: SkippedNote) => void;
	busy: boolean;
}) {
	return (
		<div className="min-h-0 flex-1 overflow-auto">
			<table className="w-full min-w-[640px] border-separate border-spacing-0 text-left text-sm">
				<caption className="sr-only">Upcoming template sends</caption>
				<thead className="sticky top-0 z-[2] bg-muted text-xs uppercase tracking-wide text-muted-foreground">
					<tr>
						<th className="sticky top-0 z-[2] bg-muted px-4 py-3 font-semibold">
							Template
						</th>
						<th className="sticky top-0 z-[2] bg-muted px-3 py-3 font-semibold">
							To
						</th>
						<th className="sticky top-0 z-[2] bg-muted px-3 py-3 font-semibold">
							About
						</th>
						<th className="sticky top-0 z-[2] bg-muted px-4 py-3 font-semibold">
							{" "}
						</th>
					</tr>
				</thead>
				<tbody>
					{rows.length === 0 && skipped.length === 0 ? (
						<tr>
							<td colSpan={4} className="px-4 py-8 text-muted-foreground">
								{empty}
							</td>
						</tr>
					) : (
						rows.map((send) => (
							<tr key={send.id} className="border-t border-border align-top">
								<td className="px-4 py-3">
									<div className="font-semibold">{send.templateName}</div>
									<div className="text-xs text-muted-foreground">
										{formatSendAt(send.sendAt)} ET
									</div>
									<Badge variant="secondary" className="mt-1">
										{TEMPLATE_KIND_COPY[send.kind].label}
									</Badge>
								</td>
								<td className="px-3 py-3">
									<div>{send.recipientName}</div>
									<div className="text-xs text-muted-foreground">
										{send.recipientEmails.length
											? send.recipientEmails.join(", ")
											: "No email on file"}
									</div>
								</td>
								<td className="px-3 py-3">
									<div>{send.summary}</div>
									<div className="text-xs text-muted-foreground">
										{send.subjectPreview}
									</div>
								</td>
								<td className="px-4 py-3">
									<div className="flex flex-wrap justify-end gap-1.5">
										<Button
											size="icon"
											variant="outline"
											className="size-8"
											aria-pressed={peopleId === send.id}
											aria-label="People"
											title="People"
											onClick={() => onPeople(send)}
										>
											<Users />
										</Button>
										<Button
											size="icon"
											className="size-8"
											aria-label="Preview"
											title="Preview"
											onClick={() => onPreview(send)}
										>
											<Eye />
										</Button>
									</div>
								</td>
							</tr>
						))
					)}
					{skipped.map((note) => (
						<tr
							key={`skip-${note.templateId}-${note.associateOID}-${note.milestoneType}-${note.milestoneDate}`}
							className="border-t border-border align-top text-muted-foreground"
						>
							<td className="px-4 py-3">
								<div>{note.templateName}</div>
								<div className="text-xs">{formatSendAt(note.sendAt)} ET</div>
							</td>
							<td className="px-3 py-3">Skipped</td>
							<td className="px-3 py-3">
								{note.displayName} · {note.milestoneType}
							</td>
							<td className="px-4 py-3 text-right">
								<Button
									size="icon"
									variant="outline"
									className="size-8"
									disabled={busy}
									aria-label={`Undo skip for ${note.displayName}`}
									title="Undo"
									onClick={() => onUndo(note)}
								>
									<Undo2 />
								</Button>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
