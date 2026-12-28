import {
	Circle,
	Document,
	Font,
	Line,
	Page,
	Path,
	pdf,
	StyleSheet,
	Svg,
	Text,
	View,
} from "@react-pdf/renderer";
import { formatDate, formatTimestamp } from "#/lib/dates";
import {
	chartGeometry,
	dailySeries,
	downloadBlob,
	type EngagementReport,
	engagementFileName,
	tablePages,
} from "#/lib/engagement-export";

Font.registerHyphenationCallback((word) => [word]);

const INK = "#231b4b";
const INDIGO = "#24338a";
const MUTED = "#5462ad";
const LINE = "#e7e7ee";
const ORANGE = "#ce451d";
const PAGE = "#ffffff";

const styles = StyleSheet.create({
	page: {
		paddingTop: 0,
		paddingBottom: 40,
		paddingHorizontal: 36,
		fontFamily: "Helvetica",
		color: INK,
		backgroundColor: PAGE,
	},
	banner: {
		marginHorizontal: -36,
		marginBottom: 18,
		paddingHorizontal: 36,
		paddingVertical: 16,
		backgroundColor: ORANGE,
	},
	bannerKicker: {
		color: "#ffffff",
		fontSize: 9,
		letterSpacing: 0.8,
		textTransform: "uppercase",
	},
	bannerTitle: {
		marginTop: 3,
		color: "#ffffff",
		fontSize: 18,
		fontFamily: "Helvetica-Bold",
	},
	bannerRange: {
		marginTop: 3,
		color: "#ffffff",
		fontSize: 10,
	},
	stats: {
		flexDirection: "row",
		marginBottom: 16,
	},
	stat: {
		flex: 1,
		borderWidth: 1,
		borderColor: LINE,
		borderRadius: 6,
		paddingVertical: 8,
		paddingHorizontal: 10,
	},
	statGap: {
		marginRight: 8,
	},
	statLabel: {
		fontSize: 8,
		color: MUTED,
		letterSpacing: 0.6,
		textTransform: "uppercase",
	},
	statValue: {
		marginTop: 3,
		fontSize: 18,
		fontFamily: "Helvetica-Bold",
	},
	sectionTitle: {
		fontSize: 12,
		fontFamily: "Helvetica-Bold",
		marginBottom: 6,
	},
	caption: {
		marginTop: 4,
		fontSize: 9,
		color: MUTED,
	},
	axis: {
		marginTop: 4,
		flexDirection: "row",
		justifyContent: "space-between",
	},
	axisLabel: {
		fontSize: 8,
		color: MUTED,
	},
	tableHead: {
		flexDirection: "row",
		borderBottomWidth: 1,
		borderBottomColor: LINE,
		paddingBottom: 4,
		marginBottom: 2,
	},
	tableRow: {
		flexDirection: "row",
		borderBottomWidth: 1,
		borderBottomColor: LINE,
		paddingVertical: 5,
	},
	headText: {
		fontSize: 8,
		color: MUTED,
		fontFamily: "Helvetica-Bold",
		textTransform: "uppercase",
	},
	cellName: { width: "28%", paddingRight: 8 },
	cellTemplate: { width: "32%", paddingRight: 8 },
	cellSent: { width: "28%", paddingRight: 8 },
	cellOpens: { width: "12%", textAlign: "right" },
	name: { fontSize: 9, fontFamily: "Helvetica-Bold" },
	email: { marginTop: 1, fontSize: 8, color: MUTED },
	cell: { fontSize: 9 },
	empty: { marginTop: 8, fontSize: 10, color: MUTED },
	footer: {
		position: "absolute",
		bottom: 16,
		left: 36,
		right: 36,
		fontSize: 8,
		color: MUTED,
	},
});

function percent(value: number) {
	return `${Math.round(value * 100)}%`;
}

function rangeLabel(report: EngagementReport) {
	const start = report.from <= report.to ? report.from : report.to;
	const end = report.from <= report.to ? report.to : report.from;
	return `${formatDate(start)} – ${formatDate(end)} · America/New_York`;
}

function Banner({
	report,
	kicker,
}: {
	report: EngagementReport;
	kicker: string;
}) {
	return (
		<View style={styles.banner}>
			<Text style={styles.bannerKicker}>{kicker}</Text>
			<Text style={styles.bannerTitle}>
				{report.templateName || "Engagement"}
			</Text>
			<Text style={styles.bannerRange}>{rangeLabel(report)}</Text>
		</View>
	);
}

function Footer() {
	return (
		<Text
			style={styles.footer}
			render={({ pageNumber, totalPages }) =>
				`Page ${pageNumber} of ${totalPages}`
			}
			fixed
		/>
	);
}

function OpensChart({ report }: { report: EngagementReport }) {
	const series = dailySeries(report.from, report.to, report.daily);
	const chart = chartGeometry(series);
	const first = chart.points[0];
	const last = chart.points[chart.points.length - 1];
	const mid = chart.points[Math.floor((chart.points.length - 1) / 2)];
	return (
		<View>
			<Text style={styles.sectionTitle}>Opens</Text>
			<Svg
				viewBox={`0 0 ${chart.width} ${chart.height}`}
				width={540}
				height={165}
			>
				<Line
					x1={chart.padding.left}
					y1={chart.height - chart.padding.bottom}
					x2={chart.width - chart.padding.right}
					y2={chart.height - chart.padding.bottom}
					stroke={LINE}
					strokeWidth={1}
				/>
				{chart.points.length > 0 ? (
					<Path d={chart.d} stroke={INDIGO} strokeWidth={2} fill="none" />
				) : null}
				{chart.points
					.filter((point) => point.opens > 0)
					.map((point) => (
						<Circle
							key={point.date}
							cx={point.x}
							cy={point.y}
							r={4}
							fill={INDIGO}
						/>
					))}
			</Svg>
			{first && last ? (
				<View style={styles.axis}>
					<Text style={styles.axisLabel}>{formatDate(first.date)}</Text>
					{mid && mid.date !== first.date && mid.date !== last.date ? (
						<Text style={styles.axisLabel}>{formatDate(mid.date)}</Text>
					) : (
						<Text style={styles.axisLabel}> </Text>
					)}
					<Text style={styles.axisLabel}>{formatDate(last.date)}</Text>
				</View>
			) : null}
			<Text style={styles.caption}>
				{report.totalOpens === 0
					? "No opens for messages queued in this range."
					: `Peak ${chart.max} open${chart.max === 1 ? "" : "s"} in a day.`}
			</Text>
		</View>
	);
}

function TableHeader() {
	return (
		<View style={styles.tableHead}>
			<Text style={[styles.headText, styles.cellName]}>Name</Text>
			<Text style={[styles.headText, styles.cellTemplate]}>Template</Text>
			<Text style={[styles.headText, styles.cellSent]}>Sent</Text>
			<Text style={[styles.headText, styles.cellOpens]}>Opens</Text>
		</View>
	);
}

export function EngagementPdf({ report }: { report: EngagementReport }) {
	const pages = tablePages(report.sends);
	const stats = [
		{ label: "Recipients", value: String(report.recipients) },
		{ label: "Open rate", value: percent(report.openRate) },
		{ label: "Total opens", value: String(report.totalOpens) },
	];
	return (
		<Document
			title="Prime Pulse engagement"
			author="Prime Pulse"
			subject={rangeLabel(report)}
		>
			<Page size="LETTER" style={styles.page}>
				<Banner report={report} kicker="Prime Pulse" />
				<View style={styles.stats}>
					{stats.map((stat, index) => (
						<View
							key={stat.label}
							style={[
								styles.stat,
								index < stats.length - 1 ? styles.statGap : {},
							]}
						>
							<Text style={styles.statLabel}>{stat.label}</Text>
							<Text style={styles.statValue}>{stat.value}</Text>
						</View>
					))}
				</View>
				<OpensChart report={report} />
				<Footer />
			</Page>
			{pages.map((rows, pageIndex) => (
				<Page
					key={rows[0]?.id ?? `empty-${pageIndex}`}
					size="LETTER"
					style={styles.page}
				>
					<Banner report={report} kicker="Prime Pulse · Recipients" />
					<TableHeader />
					{rows.length === 0 ? (
						<Text style={styles.empty}>No messages queued in this range.</Text>
					) : (
						rows.map((send) => (
							<View key={send.id} style={styles.tableRow}>
								<View style={styles.cellName}>
									<Text style={styles.name}>{send.recipientName}</Text>
									<Text style={styles.email}>{send.recipientEmail || "—"}</Text>
								</View>
								<Text style={[styles.cell, styles.cellTemplate]}>
									{send.templateName || "—"}
								</Text>
								<Text style={[styles.cell, styles.cellSent]}>
									{formatTimestamp(send.queuedAt)}
								</Text>
								<Text style={[styles.cell, styles.cellOpens]}>
									{String(send.opens)}
								</Text>
							</View>
						))
					)}
				</Page>
			))}
		</Document>
	);
}

export async function downloadEngagementPdf(report: EngagementReport) {
	const blob = await pdf(<EngagementPdf report={report} />).toBlob();
	downloadBlob(blob, engagementFileName(report.from, report.to, "pdf"));
}
