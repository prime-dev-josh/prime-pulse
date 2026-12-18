import { EmailPreviewFrame } from "#/components/email-preview-frame";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import type { UpcomingSend } from "#/lib/types";

export function EmailPreviewDialog({
	send,
	onOpenChange,
}: {
	send: UpcomingSend | null;
	onOpenChange: (open: boolean) => void;
}) {
	return (
		<Dialog open={send != null} onOpenChange={onOpenChange}>
			<DialogContent className="grid h-[min(52rem,calc(100vh-3rem))] w-[min(56rem,calc(100vw-2rem))] max-w-4xl grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden border-border bg-card p-0 sm:max-w-4xl sm:rounded-xl">
				<DialogHeader className="shrink-0 space-y-1 border-b border-border px-6 py-4 pr-12 text-left">
					<DialogTitle>Email preview</DialogTitle>
					<DialogDescription>
						{send
							? `${send.templateName} · ${send.recipientName}`
							: "How this note would look."}
					</DialogDescription>
				</DialogHeader>
				{send ? (
					<EmailPreviewFrame
						subject={send.subjectPreview}
						body={send.bodyPreview}
						media={send.emailMedia}
						kind={send.kind}
						to={
							send.recipientEmails.length
								? send.recipientEmails.join(", ")
								: "No email on file"
						}
						hint="This is a preview. Nothing is sent from Calendar."
						className="min-h-0 border-0 lg:border-0"
					/>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
