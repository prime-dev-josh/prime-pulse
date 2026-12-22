import { Mail } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import type { BodyMedia } from "#/lib/email-body";
import {
	emailPreviewSrcDoc,
	renderEmailPreviewHtml,
} from "#/lib/email-preview";
import type { TemplateKind } from "#/lib/types";
import { cn } from "#/lib/utils";

export function EmailPreviewFrame({
	subject,
	body,
	media = [],
	to,
	toControl,
	cc = [],
	hint,
	kind,
	className,
}: {
	subject: string;
	body: string;
	media?: BodyMedia[];
	to: string;
	toControl?: ReactNode;
	cc?: string[];
	hint: string;
	kind?: TemplateKind;
	className?: string;
}) {
	const origin = typeof window !== "undefined" ? window.location.origin : "";
	const html = useMemo(
		() =>
			renderEmailPreviewHtml({
				subject,
				body,
				media,
				origin,
				kind,
				listPlaceLabel: kind === "ceo_anniversary" ? "Address" : "Office",
			}),
		[subject, body, media, origin, kind],
	);

	return (
		<aside
			className={cn(
				"flex min-h-0 min-w-0 flex-col overflow-hidden border-t border-border bg-muted lg:border-t-0 lg:border-l",
				className,
			)}
		>
			<div className="shrink-0 space-y-1.5 border-b border-border px-5 py-3">
				<p className="flex items-start gap-2 text-sm font-semibold text-card-foreground">
					<Mail
						className="mt-0.5 size-4 shrink-0 text-muted-foreground"
						aria-hidden
					/>
					<span>Preview (sample): {subject.trim() || "Subject"}</span>
				</p>
				<p className="text-xs text-muted-foreground">{hint}</p>
				<p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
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
				srcDoc={emailPreviewSrcDoc(html)}
				className="min-h-[520px] w-full min-w-0 flex-1 border-0 bg-[#eef0f6] lg:min-h-0"
			/>
		</aside>
	);
}
