import { Mail } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import type { BodyMedia } from "#/lib/email-body";
import { renderEmailPreviewHtml } from "#/lib/email-preview";

export function EmailPreviewFrame({
	subject,
	body,
	media = [],
	to,
	toControl,
	cc = [],
	hint,
}: {
	subject: string;
	body: string;
	media?: BodyMedia[];
	to: string;
	toControl?: ReactNode;
	cc?: string[];
	hint: string;
}) {
	const origin = typeof window !== "undefined" ? window.location.origin : "";
	const html = useMemo(
		() =>
			renderEmailPreviewHtml({
				subject,
				body,
				media,
				origin,
			}),
		[subject, body, media, origin],
	);

	return (
		<aside className="flex min-h-0 flex-col overflow-hidden border-t border-[var(--line)] bg-[var(--brand-tint-25)] lg:border-t-0 lg:border-l">
			<div className="shrink-0 space-y-1.5 border-b border-[var(--line)] px-5 py-3">
				<p className="flex items-start gap-2 text-sm font-semibold text-[var(--brand-ink)]">
					<Mail
						className="mt-0.5 size-4 shrink-0 text-[var(--sea-ink-soft)]"
						aria-hidden
					/>
					<span>Preview (sample): {subject.trim() || "Subject"}</span>
				</p>
				<p className="text-xs text-[var(--sea-ink-soft)]">{hint}</p>
				<p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--sea-ink-soft)]">
					<span className="font-semibold uppercase tracking-wide">To</span>
					{toControl ?? to}
					{cc.length ? (
						<>
							<span aria-hidden="true">·</span>
							<span className="font-semibold uppercase tracking-wide">Cc</span>
							{cc.join(", ")}
						</>
					) : null}
				</p>
			</div>
			<iframe
				title="Email preview"
				sandbox="allow-same-origin"
				srcDoc={html}
				className="min-h-[520px] w-full flex-1 border-0 bg-[#eef0f6] lg:min-h-0"
			/>
		</aside>
	);
}
