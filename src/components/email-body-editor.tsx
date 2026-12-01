import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import {
	BODY_IMAGE_ACCEPT,
	type BodyMedia,
	clampImageWidth,
	DEFAULT_BODY_IMAGE_WIDTH,
	imageMarkdown,
	MAX_BODY_IMAGE_WIDTH,
	splitEmailBody,
} from "#/lib/email-body";
import { cn } from "#/lib/utils";

export type EmailBodyEditorHandle = {
	insertText: (text: string) => void;
	insertImage: (input: {
		alt: string;
		token: string;
		displaySrc: string;
		width?: number;
	}) => void;
	focus: () => void;
};

export const EmailBodyEditor = forwardRef<
	EmailBodyEditorHandle,
	{
		id: string;
		value: string;
		media: BodyMedia[];
		onChange: (next: string) => void;
		onFiles?: (files: File[]) => void;
		className?: string;
	}
>(function EmailBodyEditor(
	{ id, value, media, onChange, onFiles, className },
	ref,
) {
	const rootRef = useRef<HTMLDivElement>(null);
	const emittedRef = useRef(value);
	const mediaRef = useRef(media);
	mediaRef.current = media;

	function emit(next: string) {
		emittedRef.current = next;
		onChange(next);
	}

	function paint(body: string) {
		const root = rootRef.current;
		if (!root) return;
		root.replaceChildren();
		const blocks = splitEmailBody(body, mediaRef.current);
		for (const block of blocks) {
			if (block.type === "text") {
				appendText(root, block.value);
			} else {
				root.appendChild(
					createImageNode({
						alt: block.alt,
						token: block.token,
						displaySrc: block.src,
						width: block.width ?? DEFAULT_BODY_IMAGE_WIDTH,
						onResizeEnd: () => emit(serializeEditor(root)),
					}),
				);
			}
		}
	}

	// media is read from mediaRef so a later file attach does not rebuild the editor.
	// biome-ignore lint/correctness/useExhaustiveDependencies: paint reads mediaRef and should not rerun on each render
	useEffect(() => {
		if (value === emittedRef.current && rootRef.current?.childNodes.length) {
			return;
		}
		emittedRef.current = value;
		paint(value);
	}, [value]);

	useImperativeHandle(ref, () => ({
		focus() {
			rootRef.current?.focus();
		},
		insertText(text: string) {
			const root = rootRef.current;
			if (!root) return;
			root.focus();
			insertAtCaret(root, document.createTextNode(paddedToken(root, text)));
			emit(serializeEditor(root));
		},
		insertImage(input) {
			const root = rootRef.current;
			if (!root) return;
			root.focus();
			insertAtCaret(
				root,
				createImageNode({
					alt: input.alt,
					token: input.token,
					displaySrc: input.displaySrc,
					width: input.width ?? DEFAULT_BODY_IMAGE_WIDTH,
					onResizeEnd: () => emit(serializeEditor(root)),
				}),
				true,
			);
			emit(serializeEditor(root));
		},
	}));

	return (
		// biome-ignore lint/a11y/useSemanticElements: contenteditable is required so GIFs can play and be resized inline
		<div
			id={id}
			ref={rootRef}
			role="textbox"
			aria-multiline="true"
			aria-label="Body"
			tabIndex={0}
			contentEditable
			suppressContentEditableWarning
			className={cn(
				"min-h-48 w-full overflow-auto rounded-md border border-input bg-card px-3 py-2 text-base leading-relaxed shadow-sm outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm",
				"whitespace-pre-wrap",
				className,
			)}
			onInput={() => {
				const root = rootRef.current;
				if (!root) return;
				emit(serializeEditor(root));
			}}
			onPaste={(event) => {
				const files = [...event.clipboardData.files];
				if (files.length) {
					event.preventDefault();
					onFiles?.(files);
					return;
				}
				const text = event.clipboardData.getData("text/plain");
				if (!text) return;
				event.preventDefault();
				insertAtCaret(event.currentTarget, document.createTextNode(text));
				emit(serializeEditor(event.currentTarget));
			}}
			onDragOver={(event) => {
				if (event.dataTransfer.types.includes("Files")) {
					event.preventDefault();
				}
			}}
			onDrop={(event) => {
				const files = [...event.dataTransfer.files].filter((file) =>
					BODY_IMAGE_ACCEPT.split(",").includes(file.type),
				);
				if (!files.length) return;
				event.preventDefault();
				onFiles?.(files);
			}}
			onClick={(event) => {
				const image = (event.target as HTMLElement).closest(
					"[data-body-image]",
				);
				selectImage(
					rootRef.current,
					image instanceof HTMLElement ? image : null,
				);
			}}
			onKeyDown={(event) => {
				if (event.key !== "Backspace" && event.key !== "Delete") return;
				const selected = rootRef.current?.querySelector(
					"[data-body-image][data-selected]",
				);
				if (!(selected instanceof HTMLElement)) return;
				event.preventDefault();
				selected.remove();
				emit(serializeEditor(event.currentTarget));
			}}
		/>
	);
});

function paddedToken(root: HTMLElement, text: string) {
	const sel = window.getSelection();
	const node = sel?.anchorNode;
	const offset = sel?.anchorOffset ?? 0;
	if (!node || !root.contains(node)) {
		const current = serializeEditor(root);
		return current.endsWith(" ") || current.length === 0 ? text : ` ${text}`;
	}
	const source =
		node.nodeType === Node.TEXT_NODE
			? (node.textContent ?? "").slice(0, offset)
			: serializeEditor(root);
	return source.endsWith(" ") || source.length === 0 ? text : ` ${text}`;
}

function appendText(root: HTMLElement, value: string) {
	const lines = value.split("\n");
	for (let index = 0; index < lines.length; index += 1) {
		if (index > 0) root.appendChild(document.createElement("br"));
		if (lines[index]) root.appendChild(document.createTextNode(lines[index]));
	}
}

function createImageNode({
	alt,
	token,
	displaySrc,
	width,
	onResizeEnd,
}: {
	alt: string;
	token: string;
	displaySrc: string;
	width: number;
	onResizeEnd: () => void;
}) {
	const wrap = document.createElement("span");
	wrap.dataset.bodyImage = "true";
	wrap.dataset.src = token;
	wrap.dataset.alt = alt;
	wrap.dataset.width = String(width);
	wrap.contentEditable = "false";
	wrap.className = "relative my-2 block max-w-full select-none";

	const img = document.createElement("img");
	img.src = displaySrc;
	img.alt = alt;
	img.draggable = false;
	img.style.width = `${width}px`;
	img.style.maxWidth = "100%";
	img.style.height = "auto";
	img.className = "block rounded-md border border-[var(--line)] bg-white";

	const handle = document.createElement("button");
	handle.type = "button";
	handle.tabIndex = -1;
	handle.setAttribute("aria-label", "Resize image");
	handle.className =
		"absolute bottom-1 right-1 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white bg-[var(--prime-cta-bg)] shadow";

	const readout = document.createElement("span");
	readout.className =
		"pointer-events-none absolute -bottom-5 right-0 hidden rounded bg-[var(--secondary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--secondary-foreground)]";
	readout.textContent = `${width} px`;

	handle.addEventListener("pointerdown", (event) => {
		event.preventDefault();
		event.stopPropagation();
		selectImage(wrap.parentElement, wrap);
		const startX = event.clientX;
		const startWidth = wrap.offsetWidth;
		const max = Math.min(
			MAX_BODY_IMAGE_WIDTH,
			wrap.parentElement?.clientWidth ?? MAX_BODY_IMAGE_WIDTH,
		);
		readout.classList.remove("hidden");
		handle.setPointerCapture(event.pointerId);
		const move = (next: PointerEvent) => {
			const size = clampImageWidth(
				Math.min(max, startWidth + (next.clientX - startX)),
			);
			img.style.width = `${size}px`;
			wrap.dataset.width = String(size);
			readout.textContent = `${size} px`;
		};
		const up = () => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", up);
			readout.classList.add("hidden");
			onResizeEnd();
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", up);
	});

	wrap.append(img, handle, readout);
	return wrap;
}

function selectImage(root: HTMLElement | null, image: HTMLElement | null) {
	if (!root) return;
	for (const node of root.querySelectorAll("[data-body-image]")) {
		if (node instanceof HTMLElement) {
			delete node.dataset.selected;
			node.classList.remove("ring-2", "ring-[var(--prime-cta-bg)]");
		}
	}
	if (!image) return;
	image.dataset.selected = "true";
	image.classList.add("ring-2", "ring-[var(--prime-cta-bg)]");
}

function insertAtCaret(root: HTMLElement, node: Node, block = false) {
	const selection = window.getSelection();
	const inEditor =
		selection?.rangeCount &&
		selection.anchorNode &&
		root.contains(selection.anchorNode);
	if (!inEditor) {
		if (block && root.childNodes.length) {
			root.appendChild(document.createElement("br"));
		}
		root.appendChild(node);
		placeCaretAfter(root, node);
		return;
	}
	const range = selection.getRangeAt(0);
	range.deleteContents();
	if (block) {
		range.insertNode(document.createElement("br"));
		range.collapse(false);
	}
	range.insertNode(node);
	if (block) {
		const after = document.createElement("br");
		node.parentNode?.insertBefore(after, node.nextSibling);
		placeCaretAfter(root, after);
		return;
	}
	placeCaretAfter(root, node);
}

function placeCaretAfter(root: HTMLElement, node: Node) {
	const selection = window.getSelection();
	if (!selection) return;
	const range = document.createRange();
	range.setStartAfter(node);
	range.collapse(true);
	selection.removeAllRanges();
	selection.addRange(range);
	root.focus();
}

function serializeEditor(root: HTMLElement) {
	let out = "";
	const walk = (node: Node) => {
		if (node.nodeType === Node.TEXT_NODE) {
			out += node.textContent ?? "";
			return;
		}
		if (node.nodeType !== Node.ELEMENT_NODE) return;
		const el = node as HTMLElement;
		if (el.dataset.bodyImage != null) {
			const width = Number(el.dataset.width);
			out += imageMarkdown(
				el.dataset.alt || "image",
				el.dataset.src || "",
				Number.isFinite(width) ? width : undefined,
			);
			return;
		}
		if (el.tagName === "BR") {
			out += "\n";
			return;
		}
		if (el.tagName === "DIV" || el.tagName === "P") {
			if (out.length && !out.endsWith("\n")) out += "\n";
			for (const child of el.childNodes) walk(child);
			if (!out.endsWith("\n")) out += "\n";
			return;
		}
		for (const child of el.childNodes) walk(child);
	};
	for (const child of root.childNodes) walk(child);
	return out.replace(/\n+$/, "");
}
