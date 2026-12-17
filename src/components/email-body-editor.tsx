import { Bold, Italic, Underline } from "lucide-react";
import {
	forwardRef,
	type ReactNode,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import {
	BODY_IMAGE_ACCEPT,
	type BodyMedia,
	clampImageWidth,
	DEFAULT_BODY_IMAGE_WIDTH,
	imageMarkdown,
	MAX_BODY_IMAGE_WIDTH,
	splitEmailBody,
} from "#/lib/email-body";
import {
	BODY_FONT_SIZES,
	BODY_TEXT_COLORS,
	escapeHtml,
	marksFromElement,
	normalizeColor,
	paintFormattedHtml,
	parseFontSize,
	sanitizePastedHtml,
	unwrapNbsp,
	wrapWithMarks,
} from "#/lib/email-format";
import {
	EMAIL_BODY_LINE_HEIGHT,
	EMAIL_BODY_SIZE_PX,
	EMAIL_FONT,
	EMAIL_INK,
} from "#/lib/email-preview";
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

type EditorMarks = {
	bold: boolean;
	italic: boolean;
	underline: boolean;
	color: string;
	size: number | null;
};

const EMPTY_MARKS: EditorMarks = {
	bold: false,
	italic: false,
	underline: false,
	color: "",
	size: null,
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
	const savedRange = useRef<Range | null>(null);
	const emittedRef = useRef(value);
	const mediaRef = useRef(media);
	mediaRef.current = media;
	const [marks, setMarks] = useState<EditorMarks>(EMPTY_MARKS);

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
				paintFormattedHtml(root, block.value);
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
		replaceNbspInPlace(root);
	}

	// media is read from mediaRef so a later file attach does not rebuild the editor.
	// biome-ignore lint/correctness/useExhaustiveDependencies: paint reads mediaRef and should not rerun on each render
	useEffect(() => {
		if (value === emittedRef.current && rootRef.current?.childNodes.length) {
			replaceNbspInPlace(rootRef.current);
			return;
		}
		emittedRef.current = value;
		paint(value);
	}, [value]);

	useLayoutEffect(() => {
		if (rootRef.current) replaceNbspInPlace(rootRef.current);
	});

	useEffect(() => {
		function syncMarks() {
			const root = rootRef.current;
			const selection = window.getSelection();
			if (
				!root ||
				!selection?.anchorNode ||
				!root.contains(selection.anchorNode)
			) {
				return;
			}
			saveRange(root, savedRange);
			setMarks(readMarks(root, selection));
		}
		document.addEventListener("selectionchange", syncMarks);
		return () => document.removeEventListener("selectionchange", syncMarks);
	}, []);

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

	function runFormat(action: () => void) {
		const root = rootRef.current;
		if (!root) return;
		restoreRange(root, savedRange);
		root.focus();
		document.execCommand("styleWithCSS", false, "true");
		action();
		saveRange(root, savedRange);
		emit(serializeEditor(root));
		const selection = window.getSelection();
		if (selection) setMarks(readMarks(root, selection));
	}

	return (
		<div
			className={cn(
				"overflow-hidden rounded-md border border-input bg-card shadow-sm focus-within:ring-1 focus-within:ring-ring",
				className,
			)}
		>
			<div
				role="toolbar"
				aria-label="Text formatting"
				aria-controls={id}
				className="border-b border-border bg-muted/60 px-2 py-1.5"
				onMouseDown={(event) => {
					event.preventDefault();
					saveRange(rootRef.current, savedRange);
				}}
			>
				<div className="flex flex-wrap items-center gap-1">
					<FormatToggle
						label="Bold"
						active={marks.bold}
						onClick={() => runFormat(() => document.execCommand("bold"))}
					>
						<Bold />
					</FormatToggle>
					<FormatToggle
						label="Italic"
						active={marks.italic}
						onClick={() => runFormat(() => document.execCommand("italic"))}
					>
						<Italic />
					</FormatToggle>
					<FormatToggle
						label="Underline"
						active={marks.underline}
						onClick={() => runFormat(() => document.execCommand("underline"))}
					>
						<Underline />
					</FormatToggle>
					<span className="mx-1 h-5 w-px bg-border" aria-hidden />
					{BODY_FONT_SIZES.map((size) => (
						<FormatToggle
							key={size}
							label={`${size} pixel text`}
							active={marks.size === size}
							onClick={() =>
								runFormat(() => applyFontSize(rootRef.current, size))
							}
						>
							{size}
						</FormatToggle>
					))}
				</div>
				<div className="mt-1.5 flex items-center gap-1.5">
					{BODY_TEXT_COLORS.map((swatch) => (
						<button
							key={swatch.value}
							type="button"
							title={swatch.label}
							aria-label={swatch.label}
							aria-pressed={marks.color === swatch.value}
							className={cn(
								"h-6 w-6 shrink-0 rounded-full border border-black/10 shadow-sm",
								marks.color === swatch.value
									? "ring-2 ring-ring ring-offset-1 ring-offset-background"
									: "hover:scale-105",
							)}
							style={{ background: swatch.swatch }}
							onClick={() =>
								runFormat(() =>
									document.execCommand("foreColor", false, swatch.value),
								)
							}
						/>
					))}
					<label
						className="relative h-6 w-6 shrink-0 overflow-hidden rounded-full border border-dashed border-input shadow-sm"
						title="Custom color"
					>
						<span className="sr-only">Custom color</span>
						<input
							type="color"
							value={marks.color || "#231b4b"}
							aria-label="Custom color"
							className="absolute inset-0 cursor-pointer opacity-0"
							onMouseDown={(event) => {
								event.stopPropagation();
								saveRange(rootRef.current, savedRange);
							}}
							onChange={(event) => {
								const color = normalizeColor(event.target.value);
								if (!color) return;
								runFormat(() =>
									document.execCommand("foreColor", false, color),
								);
							}}
						/>
						<span
							className="pointer-events-none block h-full w-full rounded-full"
							style={{
								background:
									"conic-gradient(var(--brand-orange), var(--brand-indigo), var(--brand-jade), var(--brand-red), var(--brand-orange))",
							}}
						/>
					</label>
				</div>
			</div>
			{/* biome-ignore lint/a11y/useSemanticElements: contenteditable is required so GIFs can play and be resized inline */}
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
					"min-h-48 min-w-0 w-full overflow-x-hidden overflow-y-auto bg-card px-3 py-2 outline-none",
					"whitespace-pre-wrap break-words",
				)}
				style={{
					fontFamily: EMAIL_FONT,
					fontSize: `${EMAIL_BODY_SIZE_PX}px`,
					lineHeight: EMAIL_BODY_LINE_HEIGHT,
					color: EMAIL_INK,
				}}
				onInput={() => {
					const root = rootRef.current;
					if (!root) return;
					replaceNbspInPlace(root);
					emit(serializeEditor(root));
				}}
				onPaste={(event) => {
					const files = [...event.clipboardData.files];
					if (files.length) {
						event.preventDefault();
						onFiles?.(files);
						return;
					}
					const html = event.clipboardData.getData("text/html");
					if (html) {
						event.preventDefault();
						const safe = sanitizePastedHtml(html);
						if (safe) {
							runFormat(() =>
								document.execCommand(
									"insertHTML",
									false,
									safe.replace(/\n/g, "<br>"),
								),
							);
							return;
						}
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
		</div>
	);
});

function FormatToggle({
	label,
	active,
	onClick,
	children,
}: {
	label: string;
	active: boolean;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			title={label}
			aria-label={label}
			aria-pressed={active}
			className={cn(
				"inline-flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-xs font-medium [&_svg]:h-3.5 [&_svg]:w-3.5",
				active
					? "bg-background text-foreground shadow-sm"
					: "text-muted-foreground hover:bg-background/70 hover:text-foreground",
			)}
			onClick={onClick}
		>
			{children}
		</button>
	);
}

function readMarks(root: HTMLElement, selection: Selection): EditorMarks {
	try {
		return {
			bold: document.queryCommandState("bold"),
			italic: document.queryCommandState("italic"),
			underline: document.queryCommandState("underline"),
			color: readInlineColor(root, selection),
			size: readSelectionSize(root, selection),
		};
	} catch {
		return EMPTY_MARKS;
	}
}

function formatAncestor(root: HTMLElement, selection: Selection) {
	const node = selection.anchorNode;
	if (!node || !root.contains(node)) return null;
	return node instanceof Element ? node : node.parentElement;
}

function readInlineColor(root: HTMLElement, selection: Selection) {
	let current = formatAncestor(root, selection);
	while (current && current !== root) {
		const color = normalizeColor(current.style.color);
		if (color) return color;
		current = current.parentElement;
	}
	return "";
}

function readSelectionSize(root: HTMLElement, selection: Selection) {
	let current = formatAncestor(root, selection);
	while (current && current !== root) {
		const size = parseFontSize(current.style.fontSize);
		if (size) return BODY_FONT_SIZES.find((item) => item === size) ?? null;
		current = current.parentElement;
	}
	return null;
}

function applyFontSize(root: HTMLElement | null, px: number) {
	if (!root) return;
	document.execCommand("fontSize", false, "7");
	for (const node of root.querySelectorAll("font[size='7'], span")) {
		if (!(node instanceof HTMLElement)) continue;
		const fontSize = node.style.fontSize;
		if (
			node.getAttribute("size") === "7" ||
			fontSize === "xxx-large" ||
			fontSize === "xx-large" ||
			fontSize === "-webkit-xxx-large"
		) {
			node.removeAttribute("size");
			node.style.fontSize = `${px}px`;
		}
	}
}

function saveRange(
	root: HTMLElement | null,
	bucket: { current: Range | null },
) {
	const selection = window.getSelection();
	if (
		!root ||
		!selection?.rangeCount ||
		!selection.anchorNode ||
		!root.contains(selection.anchorNode)
	) {
		return;
	}
	bucket.current = selection.getRangeAt(0).cloneRange();
}

function restoreRange(root: HTMLElement, bucket: { current: Range | null }) {
	const range = bucket.current;
	if (!range) {
		root.focus();
		return;
	}
	const selection = window.getSelection();
	if (!selection) return;
	selection.removeAllRanges();
	selection.addRange(range);
	root.focus();
}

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
	wrap.className = "relative my-2 mx-auto block w-fit max-w-full select-none";

	const img = document.createElement("img");
	img.src = displaySrc;
	img.alt = alt;
	img.draggable = false;
	img.style.width = `${width}px`;
	img.style.maxWidth = "100%";
	img.style.height = "auto";
	img.className = "block rounded-md border border-border bg-white";

	const handle = document.createElement("button");
	handle.type = "button";
	handle.tabIndex = -1;
	handle.setAttribute("aria-label", "Resize image");
	handle.className =
		"absolute bottom-1 right-1 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white bg-[var(--prime-cta-bg)] shadow";

	const readout = document.createElement("span");
	readout.className =
		"pointer-events-none absolute -bottom-5 right-0 hidden rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground";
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

function replaceNbspInPlace(root: HTMLElement) {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	while (walker.nextNode()) {
		const node = walker.currentNode;
		if (!(node instanceof Text)) continue;
		if (node.parentElement?.closest("[data-body-image]")) continue;
		const next = unwrapNbsp(node.data);
		if (next !== node.data) node.data = next;
	}
}

function serializeEditor(root: HTMLElement) {
	let out = "";
	const walk = (node: Node) => {
		if (node.nodeType === Node.TEXT_NODE) {
			out += escapeHtml(node.textContent ?? "");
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
		if (/^(B|STRONG|I|EM|U|SPAN|FONT)$/.test(el.tagName)) {
			out += wrapWithMarks(serializeChildren(el), marksFromElement(el));
			return;
		}
		for (const child of el.childNodes) walk(child);
	};
	const serializeChildren = (el: HTMLElement) => {
		const saved = out;
		out = "";
		for (const child of el.childNodes) walk(child);
		const inner = out;
		out = saved;
		return inner;
	};
	for (const child of root.childNodes) walk(child);
	return out.replace(/\n+$/, "");
}
