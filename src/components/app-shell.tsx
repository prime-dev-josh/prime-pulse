import type { ReactNode } from "react";
import { ThemePicker } from "#/components/theme-picker";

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
				<div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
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
					<ThemePicker />
				</div>
			</header>
			<div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-hidden px-4 py-6 sm:px-6">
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
