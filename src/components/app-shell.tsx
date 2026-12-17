import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ThemePicker } from "#/components/theme-picker";
import { cn } from "#/lib/utils";

const NAV = [
	{ to: "/templates", label: "Templates" },
	{ to: "/calendar", label: "Calendar" },
	{ to: "/analytics", label: "Engagement" },
] as const;

export function AppShell({
	heading,
	title,
	children,
}: {
	heading: string;
	title: string;
	children: ReactNode;
}) {
	return (
		<div className="flex h-dvh flex-col overflow-hidden bg-[var(--prime-page-bg)] text-[var(--foreground)]">
			<header className="relative z-20 shrink-0 bg-[var(--prime-header-bg)] text-[var(--prime-header-fg)] shadow-[inset_0_-3px_0_#f15d2a]">
				<div className="flex w-full flex-wrap items-center gap-3 px-4 py-2.5 sm:px-6">
					<div className="flex min-w-0 items-center gap-3.5">
						<img
							src="/prime-ae-logo-white.png"
							alt="PRIME AE"
							className="h-7 w-auto"
						/>
						<span
							aria-hidden="true"
							className="hidden h-5 w-px bg-white/45 sm:block"
						/>
						<p className="text-sm font-bold tracking-wide">Prime Pulse</p>
					</div>
					<nav className="flex items-center gap-1" aria-label="Prime Pulse">
						{NAV.map((item) => (
							<Link
								key={item.to}
								to={item.to}
								className={cn(
									"rounded-md px-3 py-1.5 text-sm font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-white",
								)}
								activeProps={{
									className: "bg-white/15 text-white",
								}}
							>
								{item.label}
							</Link>
						))}
					</nav>
					<div className="ml-auto">
						<ThemePicker />
					</div>
				</div>
			</header>
			<div className="mx-auto flex min-h-0 w-full max-w-screen-2xl flex-1 flex-col overflow-hidden px-4 py-6 sm:px-6">
				<div className="mb-6 shrink-0">
					<h1 className="text-2xl font-semibold tracking-tight text-[var(--prime-page-fg)]">
						{heading}
					</h1>
					<p className="mt-1 text-sm text-[var(--prime-page-fg-muted)]">
						{title}
					</p>
				</div>
				<main className="flex min-h-0 flex-1 flex-col overflow-hidden">
					{children}
				</main>
			</div>
		</div>
	);
}
