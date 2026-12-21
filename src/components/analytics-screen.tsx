import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { AppShell } from "#/components/app-shell";
import { Button } from "#/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "#/components/ui/table";
import { formatTimestamp } from "#/lib/dates";
import {
	chartGeometry,
	dailySeries,
	downloadBlob,
	type EngagementReport,
	engagementCsv,
	engagementFileName,
	engagementForTemplate,
	summarizeByTemplate,
} from "#/lib/engagement-export";
import { actionErrorMessage, toastError } from "#/lib/toast";
import { cn } from "#/lib/utils";
import { getEmailAnalytics, getTemplates } from "#/server/functions";

const ENGAGEMENT_TABS = [
	{ id: "overview", label: "Overview" },
	{ id: "recipients", label: "Recipients" },
] as const;

type EngagementTab = (typeof ENGAGEMENT_TABS)[number]["id"];

function todayEt(now = new Date()) {
	return new Intl.DateTimeFormat("en-CA", {
		timeZone: "America/New_York",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(now);
}

function shiftDate(iso: string, days: number) {
	const [year, month, day] = iso.split("-").map(Number);
	const next = new Date(Date.UTC(year, (month ?? 1) - 1, (day ?? 1) + days));
	return next.toISOString().slice(0, 10);
}

function percent(value: number) {
	return `${Math.round(value * 100)}%`;
}

function TemplateFilterCard({
	name,
	recipients,
	openRate,
	opens,
	selected,
	pending,
	onSelect,
}: {
	name: string;
	recipients: number;
	openRate: number;
	opens: number;
	selected: boolean;
	pending: boolean;
	onSelect: () => void;
}) {
	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={onSelect}
			className={cn(
				"min-w-[13.5rem] flex-1 rounded-xl border bg-card p-4 text-left shadow-sm transition-colors",
				selected
					? "border-[var(--brand-orange)] bg-[color-mix(in_srgb,var(--brand-orange)_8%,var(--card))]"
					: "border-border hover:border-[var(--brand-indigo)]",
			)}
		>
			<p className="text-sm font-semibold leading-snug">{name}</p>
			<dl className="mt-3 grid grid-cols-3 gap-2">
				<div>
					<dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
						Recipients
					</dt>
					<dd className="mt-0.5 text-lg font-semibold tabular-nums">
						{pending ? "…" : recipients}
					</dd>
				</div>
				<div>
					<dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
						Open rate
					</dt>
					<dd className="mt-0.5 text-lg font-semibold tabular-nums">
						{pending ? "…" : percent(openRate)}
					</dd>
				</div>
				<div>
					<dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
						Opens
					</dt>
					<dd className="mt-0.5 text-lg font-semibold tabular-nums">
						{pending ? "…" : opens}
					</dd>
				</div>
			</dl>
		</button>
	);
}

function EngagementChart({
	from,
	to,
	daily,
}: {
	from: string;
	to: string;
	daily: Array<{ date: string; opens: number }>;
}) {
	const chart = chartGeometry(dailySeries(from, to, daily));
	return (
		<svg
			viewBox={`0 0 ${chart.width} ${chart.height}`}
			className="h-56 w-full"
			role="img"
			aria-label="Opens by day"
		>
			<line
				x1={chart.pad}
				y1={chart.height - chart.pad}
				x2={chart.width - chart.pad}
				y2={chart.height - chart.pad}
				stroke="var(--border)"
			/>
			{chart.points.length > 0 ? (
				<path
					d={chart.d}
					fill="none"
					stroke="var(--brand-indigo)"
					strokeWidth="2"
				/>
			) : null}
			{chart.points
				.filter((point) => point.opens > 0)
				.map((point) => (
					<circle
						key={point.date}
						cx={point.x}
						cy={point.y}
						r={4}
						fill="var(--brand-indigo)"
					/>
				))}
		</svg>
	);
}

export function AnalyticsScreen() {
	const today = todayEt();
	const [from, setFrom] = useState(shiftDate(today, -29));
	const [to, setTo] = useState(today);
	const [applied, setApplied] = useState({
		from: shiftDate(today, -29),
		to: today,
	});
	const [template, setTemplate] = useState<string | null>(null);
	const [tab, setTab] = useState<EngagementTab>("overview");
	const analytics = useQuery({
		queryKey: ["email-analytics", applied.from, applied.to],
		queryFn: () =>
			getEmailAnalytics({ data: { from: applied.from, to: applied.to } }),
		retry: false,
	});
	const catalog = useQuery({
		queryKey: ["templates"],
		queryFn: () => getTemplates(),
		retry: false,
	});
	const [exporting, setExporting] = useState<"pdf" | "csv" | null>(null);
	const templates = useMemo(
		() =>
			summarizeByTemplate(
				analytics.data?.sends ?? [],
				(catalog.data ?? []).map((item) => item.name),
			),
		[analytics.data, catalog.data],
	);
	const report: EngagementReport | null = useMemo(() => {
		if (!analytics.data) return null;
		const selected = templates.some((row) => row.templateName === template)
			? template
			: null;
		return engagementForTemplate(
			{
				from: analytics.data.from,
				to: analytics.data.to,
				recipients: analytics.data.recipients,
				openRate: analytics.data.openRate,
				totalOpens: analytics.data.totalOpens,
				daily: analytics.data.daily,
				sends: analytics.data.sends,
			},
			analytics.data.dailyByTemplate,
			selected,
		);
	}, [analytics.data, template, templates]);
	const stats = useMemo(
		() => [
			{ label: "Recipients", value: String(report?.recipients ?? 0) },
			{ label: "Open rate", value: percent(report?.openRate ?? 0) },
			{ label: "Total opens", value: String(report?.totalOpens ?? 0) },
		],
		[report],
	);

	async function exportPdf() {
		if (!report) return;
		setExporting("pdf");
		try {
			const { downloadEngagementPdf } = await import(
				"#/components/engagement-pdf"
			);
			await downloadEngagementPdf(report);
		} catch (error) {
			toastError(actionErrorMessage(error, "Could not export the PDF"));
		} finally {
			setExporting(null);
		}
	}

	function exportCsv() {
		if (!report) return;
		setExporting("csv");
		try {
			const csv = engagementCsv(report, formatTimestamp);
			downloadBlob(
				new Blob([csv], { type: "text/csv;charset=utf-8" }),
				engagementFileName(report.from, report.to, "csv"),
			);
		} catch (error) {
			toastError(actionErrorMessage(error, "Could not export the CSV"));
		} finally {
			setExporting(null);
		}
	}

	return (
		<AppShell
			heading="Engagement"
			title="Opens are image loads. Queued messages in this range, America/New_York."
		>
			<div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
				<Card className="shrink-0 shadow-sm">
					<CardContent className="p-4">
						<form
							className="flex flex-wrap items-end gap-3"
							onSubmit={(event) => {
								event.preventDefault();
								setTemplate(null);
								setApplied({ from, to });
							}}
						>
							<div className="space-y-1">
								<Label htmlFor="analytics-from">From</Label>
								<Input
									id="analytics-from"
									type="date"
									value={from}
									onChange={(event) => setFrom(event.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<Label htmlFor="analytics-to">To</Label>
								<Input
									id="analytics-to"
									type="date"
									value={to}
									onChange={(event) => setTo(event.target.value)}
								/>
							</div>
							<Button type="submit">Apply</Button>
							<Button
								type="button"
								variant="outline"
								disabled={!report || exporting != null}
								onClick={() => void exportPdf()}
							>
								{exporting === "pdf" ? "Exporting…" : "Export PDF"}
							</Button>
							<Button
								type="button"
								variant="outline"
								disabled={!report || exporting != null}
								onClick={exportCsv}
							>
								Export CSV
							</Button>
						</form>
					</CardContent>
				</Card>
				{analytics.isError ? (
					<p className="text-sm text-destructive">
						{actionErrorMessage(analytics.error, "Could not load engagement")}
					</p>
				) : null}
				{catalog.isError ? (
					<p className="text-sm text-destructive">
						{actionErrorMessage(catalog.error, "Could not load templates")}
					</p>
				) : null}
				<nav className="shrink-0" aria-label="Engagement">
					<div
						role="tablist"
						className="flex rounded-xl border border-border bg-card p-1 shadow-sm"
					>
						{ENGAGEMENT_TABS.map((item) => (
							<Button
								key={item.id}
								type="button"
								role="tab"
								id={`engagement-tab-${item.id}`}
								aria-selected={tab === item.id}
								aria-controls={`engagement-panel-${item.id}`}
								variant={tab === item.id ? "default" : "ghost"}
								onClick={() => setTab(item.id)}
								className="min-w-0 flex-1 rounded-lg px-2 py-2 text-sm font-semibold shadow-none"
							>
								{item.label}
							</Button>
						))}
					</div>
				</nav>
				{report?.templateName ? (
					<div className="flex shrink-0 items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-2 text-sm shadow-sm">
						<p>
							Scoped to{" "}
							<span className="font-semibold">{report.templateName}</span>
						</p>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={() => setTemplate(null)}
						>
							Show all
						</Button>
					</div>
				) : null}
				{tab === "overview" ? (
					<div
						id="engagement-panel-overview"
						role="tabpanel"
						aria-labelledby="engagement-tab-overview"
						className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto"
					>
						<div className="grid shrink-0 gap-3 sm:grid-cols-3">
							{stats.map((stat) => (
								<Card key={stat.label} className="shadow-sm">
									<CardHeader className="space-y-1 p-4">
										<CardDescription className="text-xs font-semibold uppercase tracking-wide">
											{stat.label}
										</CardDescription>
										<CardTitle className="text-2xl font-semibold">
											{analytics.isPending ? "…" : stat.value}
										</CardTitle>
									</CardHeader>
								</Card>
							))}
						</div>
						<Card className="shadow-sm">
							<CardHeader className="flex-row items-center justify-between gap-3 space-y-0 p-4 pb-2">
								<CardTitle className="text-base">Opens</CardTitle>
								<p className="flex gap-4 text-xs text-muted-foreground">
									<span>
										<span className="mr-1 inline-block size-2 rounded-full bg-[var(--brand-indigo)]" />
										Opens
									</span>
								</p>
							</CardHeader>
							<CardContent className="p-4 pt-0">
								{report && report.totalOpens === 0 ? (
									<p className="py-8 text-sm text-muted-foreground">
										No opens for messages queued in this range.
									</p>
								) : (
									<EngagementChart
										from={applied.from}
										to={applied.to}
										daily={report?.daily ?? []}
									/>
								)}
							</CardContent>
						</Card>
					</div>
				) : null}
				{tab === "recipients" ? (
					<div
						id="engagement-panel-recipients"
						role="tabpanel"
						aria-labelledby="engagement-tab-recipients"
						className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto"
					>
						<Card className="shrink-0 shadow-sm">
							<CardHeader className="space-y-1 p-4 pb-2">
								<CardTitle className="text-base">By template</CardTitle>
								<CardDescription>
									Every template is listed, including ones with no sends. Select
									a card to filter this list and scope Overview.
								</CardDescription>
							</CardHeader>
							<CardContent className="p-4 pt-2">
								<div className="flex flex-wrap gap-3">
									<TemplateFilterCard
										name="All templates"
										recipients={analytics.data?.recipients ?? 0}
										openRate={analytics.data?.openRate ?? 0}
										opens={analytics.data?.totalOpens ?? 0}
										selected={!report?.templateName}
										pending={analytics.isPending}
										onSelect={() => setTemplate(null)}
									/>
									{catalog.isPending ? (
										<p className="self-center text-sm text-muted-foreground">
											Loading templates…
										</p>
									) : (
										templates.map((row) => (
											<TemplateFilterCard
												key={row.templateName}
												name={row.templateName}
												recipients={row.recipients}
												openRate={row.openRate}
												opens={row.totalOpens}
												selected={report?.templateName === row.templateName}
												pending={analytics.isPending}
												onSelect={() => setTemplate(row.templateName)}
											/>
										))
									)}
								</div>
							</CardContent>
						</Card>
						<Card className="shrink-0 overflow-hidden shadow-sm">
							<Table className="min-w-[640px]">
								<TableHeader className="sticky top-0 bg-card">
									<TableRow>
										<TableHead>Name</TableHead>
										<TableHead>Template</TableHead>
										<TableHead>Sent</TableHead>
										<TableHead>Opens</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{(report?.sends ?? []).map((send) => (
										<TableRow key={send.id}>
											<TableCell>
												<p className="font-medium">{send.recipientName}</p>
												<p className="text-xs text-muted-foreground">
													{send.recipientEmail}
												</p>
											</TableCell>
											<TableCell>{send.templateName || "—"}</TableCell>
											<TableCell>{formatTimestamp(send.queuedAt)}</TableCell>
											<TableCell>{send.opens}</TableCell>
										</TableRow>
									))}
									{report && report.sends.length === 0 ? (
										<TableRow>
											<TableCell colSpan={4} className="text-muted-foreground">
												No messages queued in this range.
											</TableCell>
										</TableRow>
									) : null}
								</TableBody>
							</Table>
						</Card>
					</div>
				) : null}
			</div>
		</AppShell>
	);
}
