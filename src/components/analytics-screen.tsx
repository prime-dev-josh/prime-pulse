import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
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
	LoadingRegion,
	Skeleton,
	SkeletonCard,
} from "#/components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "#/components/ui/table";
import { formatDate, formatMonthDay, formatTimestamp } from "#/lib/dates";
import {
	chartGeometry,
	chartTickIndexes,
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
						{pending ? <Skeleton className="h-6 w-10" /> : recipients}
					</dd>
				</div>
				<div>
					<dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
						Open rate
					</dt>
					<dd className="mt-0.5 text-lg font-semibold tabular-nums">
						{pending ? <Skeleton className="h-6 w-12" /> : percent(openRate)}
					</dd>
				</div>
				<div>
					<dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
						Opens
					</dt>
					<dd className="mt-0.5 text-lg font-semibold tabular-nums">
						{pending ? <Skeleton className="h-6 w-10" /> : opens}
					</dd>
				</div>
			</dl>
		</button>
	);
}

function axisDateLabel(iso: string, from: string, to: string) {
	return from.slice(0, 4) === to.slice(0, 4)
		? formatMonthDay(iso)
		: formatDate(iso);
}

function openCountLabel(opens: number) {
	return `${opens} open${opens === 1 ? "" : "s"}`;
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
	const wrapRef = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(720);
	useEffect(() => {
		const node = wrapRef.current;
		if (!node) return;
		const update = () => setWidth(Math.max(320, Math.round(node.clientWidth)));
		update();
		const observer = new ResizeObserver(update);
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	const chart = chartGeometry(dailySeries(from, to, daily), width, 260, {
		top: 18,
		right: 18,
		bottom: 46,
		left: 52,
	});
	const [hoverIndex, setHoverIndex] = useState<number | null>(null);
	const hover = hoverIndex == null ? null : (chart.points[hoverIndex] ?? null);
	const xTicks = chartTickIndexes(chart.points.length);
	const plotBottom = chart.height - chart.padding.bottom;
	const plotRight = chart.width - chart.padding.right;

	function nearestIndex(clientX: number, svg: SVGSVGElement) {
		if (chart.points.length === 0) return null;
		const rect = svg.getBoundingClientRect();
		const x = ((clientX - rect.left) / rect.width) * chart.width;
		let best = 0;
		for (let index = 1; index < chart.points.length; index += 1) {
			if (
				Math.abs(chart.points[index].x - x) < Math.abs(chart.points[best].x - x)
			) {
				best = index;
			}
		}
		return best;
	}

	return (
		<div ref={wrapRef} className="relative">
			<svg
				viewBox={`0 0 ${chart.width} ${chart.height}`}
				className="h-[260px] w-full touch-none"
				role="img"
				aria-label="Opens by day"
				onMouseMove={(event) =>
					setHoverIndex(nearestIndex(event.clientX, event.currentTarget))
				}
				onMouseLeave={() => setHoverIndex(null)}
			>
				{chart.yTicks.map((tick) => {
					const y = chart.yOf(tick);
					return (
						<g key={tick}>
							<line
								x1={chart.padding.left}
								y1={y}
								x2={plotRight}
								y2={y}
								stroke="var(--border)"
							/>
							<text
								x={chart.padding.left - 8}
								y={y + 4}
								textAnchor="end"
								fill="var(--muted-foreground)"
								fontSize="11"
							>
								{tick}
							</text>
						</g>
					);
				})}
				<line
					x1={chart.padding.left}
					y1={chart.padding.top}
					x2={chart.padding.left}
					y2={plotBottom}
					stroke="var(--border)"
				/>
				<line
					x1={chart.padding.left}
					y1={plotBottom}
					x2={plotRight}
					y2={plotBottom}
					stroke="var(--border)"
				/>
				<text
					x={14}
					y={chart.height / 2}
					textAnchor="middle"
					fill="var(--muted-foreground)"
					fontSize="11"
					transform={`rotate(-90 14 ${chart.height / 2})`}
				>
					Opens
				</text>
				{xTicks.map((index) => {
					const point = chart.points[index];
					if (!point) return null;
					return (
						<g key={point.date}>
							<line
								x1={point.x}
								y1={plotBottom}
								x2={point.x}
								y2={plotBottom + 4}
								stroke="var(--border)"
							/>
							<text
								x={point.x}
								y={plotBottom + 18}
								textAnchor="middle"
								fill="var(--muted-foreground)"
								fontSize="11"
							>
								{axisDateLabel(point.date, from, to)}
							</text>
						</g>
					);
				})}
				<text
					x={(chart.padding.left + plotRight) / 2}
					y={chart.height - 8}
					textAnchor="middle"
					fill="var(--muted-foreground)"
					fontSize="11"
				>
					Date
				</text>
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
				{hover ? (
					<g>
						<line
							x1={hover.x}
							y1={chart.padding.top}
							x2={hover.x}
							y2={plotBottom}
							stroke="var(--brand-indigo-light)"
							strokeDasharray="3 3"
						/>
						<circle
							cx={hover.x}
							cy={hover.y}
							r={6}
							fill="var(--card)"
							stroke="var(--brand-indigo)"
							strokeWidth="2"
						/>
					</g>
				) : null}
			</svg>
			{hover ? (
				<div
					className="pointer-events-none absolute z-10 min-w-28 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs shadow-sm"
					style={{
						left: `${(hover.x / chart.width) * 100}%`,
						top: `${(hover.y / chart.height) * 100}%`,
						transform:
							hover.x > chart.width * 0.72
								? "translate(calc(-100% - 10px), calc(-100% - 10px))"
								: "translate(10px, calc(-100% - 10px))",
					}}
				>
					<p className="font-semibold text-foreground">
						{formatDate(hover.date)}
					</p>
					<p className="text-muted-foreground">{openCountLabel(hover.opens)}</p>
				</div>
			) : null}
			<p className="sr-only" aria-live="polite">
				{hover
					? `${formatDate(hover.date)}: ${openCountLabel(hover.opens)}`
					: "Hover a day to read opens."}
			</p>
		</div>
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
						{analytics.isPending ? (
							<LoadingRegion
								label="Loading engagement"
								className="flex min-h-0 flex-1 flex-col gap-4"
							>
								<div className="grid shrink-0 gap-3 sm:grid-cols-3">
									{stats.map((stat) => (
										<SkeletonCard key={stat.label}>
											<Skeleton className="h-3 w-20" />
											<Skeleton className="mt-3 h-8 w-16" />
										</SkeletonCard>
									))}
								</div>
								<SkeletonCard>
									<Skeleton className="h-4 w-16" />
									<Skeleton className="mt-4 h-[260px] w-full rounded-lg" />
								</SkeletonCard>
							</LoadingRegion>
						) : (
							<>
								<div className="grid shrink-0 gap-3 sm:grid-cols-3">
									{stats.map((stat) => (
										<Card key={stat.label} className="shadow-sm">
											<CardHeader className="space-y-1 p-4">
												<CardDescription className="text-xs font-semibold uppercase tracking-wide">
													{stat.label}
												</CardDescription>
												<CardTitle className="text-2xl font-semibold">
													{stat.value}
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
							</>
						)}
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
										<LoadingRegion
											label="Loading template cards"
											className="flex flex-wrap gap-3"
										>
											{["a", "b", "c", "d"].map((key) => (
												<SkeletonCard
													key={key}
													className="min-w-[13.5rem] flex-1"
												>
													<Skeleton className="h-4 w-32" />
													<div className="mt-3 grid grid-cols-3 gap-2">
														<Skeleton className="h-8 w-full" />
														<Skeleton className="h-8 w-full" />
														<Skeleton className="h-8 w-full" />
													</div>
												</SkeletonCard>
											))}
										</LoadingRegion>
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
									{analytics.isPending
										? ["a", "b", "c", "d", "e"].map((key) => (
												<TableRow key={key}>
													<TableCell>
														<Skeleton className="h-4 w-32" />
														<Skeleton className="mt-2 h-3 w-40" />
													</TableCell>
													<TableCell>
														<Skeleton className="h-4 w-36" />
													</TableCell>
													<TableCell>
														<Skeleton className="h-4 w-28" />
													</TableCell>
													<TableCell>
														<Skeleton className="h-4 w-8" />
													</TableCell>
												</TableRow>
											))
										: (report?.sends ?? []).map((send) => (
												<TableRow key={send.id}>
													<TableCell>
														<p className="font-medium">{send.recipientName}</p>
														<p className="text-xs text-muted-foreground">
															{send.recipientEmail}
														</p>
													</TableCell>
													<TableCell>{send.templateName || "—"}</TableCell>
													<TableCell>
														{formatTimestamp(send.queuedAt)}
													</TableCell>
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
