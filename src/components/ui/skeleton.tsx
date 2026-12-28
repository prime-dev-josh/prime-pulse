import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "#/lib/utils";

const TEXT_LINES = [
	{ id: "full", width: "w-full" },
	{ id: "wide", width: "w-11/12" },
	{ id: "long", width: "w-4/5" },
	{ id: "mid", width: "w-2/3" },
	{ id: "short", width: "w-1/2" },
	{ id: "tail", width: "w-3/5" },
] as const;

export const WEEKDAY_SLOTS = [
	"sun",
	"mon",
	"tue",
	"wed",
	"thu",
	"fri",
	"sat",
] as const;
export const MONTH_SLOTS = Array.from(
	{ length: 42 },
	(_, index) => `cell-${index + 1}`,
);

export function Skeleton({
	className,
	...props
}: HTMLAttributes<HTMLDivElement>) {
	return (
		<div
			aria-hidden="true"
			className={cn("animate-pulse rounded-md bg-muted", className)}
			{...props}
		/>
	);
}

export function SkeletonText({
	lines = 3,
	className,
}: {
	lines?: number;
	className?: string;
}) {
	return (
		<div className={cn("space-y-2", className)}>
			{TEXT_LINES.slice(0, lines).map((line) => (
				<Skeleton key={line.id} className={cn("h-3", line.width)} />
			))}
		</div>
	);
}

export function SkeletonInput({ className }: { className?: string }) {
	return <Skeleton className={cn("h-9 w-full rounded-md", className)} />;
}

export function SkeletonButton({ className }: { className?: string }) {
	return <Skeleton className={cn("h-9 w-24 rounded-md", className)} />;
}

export function SkeletonCard({
	className,
	children,
}: {
	className?: string;
	children?: ReactNode;
}) {
	return (
		<div
			className={cn(
				"rounded-xl border border-border bg-card p-4 shadow-sm",
				className,
			)}
		>
			{children ?? (
				<>
					<Skeleton className="h-4 w-1/3" />
					<SkeletonText className="mt-3" />
				</>
			)}
		</div>
	);
}

export function LoadingRegion({
	label,
	className,
	children,
}: {
	label: string;
	className?: string;
	children: ReactNode;
}) {
	return (
		<output
			aria-live="polite"
			aria-busy="true"
			className={cn("block", className)}
		>
			<span className="sr-only">{label}</span>
			{children}
		</output>
	);
}
