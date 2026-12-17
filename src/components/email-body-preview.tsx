import { type BodyMedia, splitEmailBody } from "#/lib/email-body";
import { cn } from "#/lib/utils";

export function EmailBodyPreview({
	body,
	media = [],
	className,
	empty = "Body",
}: {
	body: string;
	media?: BodyMedia[];
	className?: string;
	empty?: string;
}) {
	const blocks = splitEmailBody(body, media);
	const hasContent = blocks.some((block) =>
		block.type === "image" ? true : block.value.length > 0,
	);
	if (!hasContent) {
		return <p className={cn("text-sm leading-relaxed", className)}>{empty}</p>;
	}
	return (
		<div className={cn("text-sm leading-relaxed", className)}>
			{blocks.map((block) =>
				block.type === "text" ? (
					<span key={block.key} className="whitespace-pre-wrap">
						{block.value}
					</span>
				) : (
					<img
						key={block.key}
						src={block.src}
						alt={block.alt}
						style={{
							width: block.width ? `${block.width}px` : undefined,
							maxWidth: "100%",
							height: "auto",
						}}
						className="mx-auto my-3 block rounded-md border border-border bg-white"
					/>
				),
			)}
		</div>
	);
}
