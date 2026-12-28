import { Bold, Highlighter, Italic, Link, Underline } from "lucide-react";
import {
	forwardRef,
	type ReactNode,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { Input } from "#/components/ui/input";
import {
	BODY_IMAGE_ACCEPT,
	type BodyMedia,
	clampImageWidth,
	DEFAULT_BODY_IMAGE_WIDTH,
	imageHeightForWidth,
	imageMarkdown,
	MAX_BODY_IMAGE_WIDTH,
	splitEmailBody,
} from "#/lib/email-body";
import {
	BODY_FONT_SIZES,
	BODY_HIGHLIGHT_COLORS,
	BODY_TEXT_COLORS,
	escapeHtml,
	marksFromElement,
	normalizeColor,
	paintFormattedHtml,
	parseFontSize,
	sanitizeHref,
	sanitizePastedHtml,
	unwrapNbsp,
	wrapWithMarks,
} from "#/lib/email-format";
import {
	EMAIL_BODY_LINE_PX,
	EMAIL_BODY_SIZE_PX,
	EMAIL_BODY_WIDTH,
	EMAIL_FONT,
} from "#/lib/email-preview";
import { cn } from "#/lib/utils";

export type EmailBodyEditorHandle = {
	insertText: (text: string) => void;
	insertImage: (input: {
		alt: string;
		token: string;
		displaySrc: string;
		width?: number;
		height?: number;
	}) => void;
	focus: () => void;
};

type EditorMarks = {
	bold: boolean;
	italic: boolean;
	underline: boolean;
	color: string;
	highlight: string;
	href: string;
	size: number | null;
};

const EMPTY_MARKS: EditorMarks = {
	bold: false,
	italic: false,
	underline: false,
	color: "",
	highlight: "",
	href: "",
	size: null,
};

type FormatMenu = "color" | "highlight" | "link" | null;

/** Inset from the textbox border. Shell grows by this on each side so wrap stays EMAIL_BODY_WIDTH. */
const EDITOR_PAD_X_PX = 12;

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
	const [menu, setMenu] = useState<FormatMenu>(null);
	const [linkHref, setLinkHref] = useState("");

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
						height: block.height,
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
					height: input.height,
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

	function applyLinkFromMenu() {
		const href = sanitizeHref(linkHref);
		if (!href) return;
		runFormat(() => applyLink(rootRef.current, href));
		setMenu(null);
	}

	return (
		<div
			className={cn(
				"box-border max-w-full overflow-hidden rounded-md border border-input bg-card shadow-sm focus-within:ring-1 focus-within:ring-ring",
				className,
			)}
			style={{ width: `${EMAIL_BODY_WIDTH + EDITOR_PAD_X_PX * 2}px` }}
		>
			<div
				role="toolbar"
				aria-label="Text formatting"
				aria-controls={id}
				className="border-b border-border bg-muted/60 py-1.5"
				style={{ paddingLeft: EDITOR_PAD_X_PX, paddingRight: EDITOR_PAD_X_PX }}
				onMouseDown={(event) => {
					const target = event.target as HTMLElement;
					saveRange(rootRef.current, savedRange);
					if (target.closest("input, textarea")) return;
					event.preventDefault();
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
					<span className="mx-1 h-5 w-px bg-border" aria-hidden />
					<FormatPopover
						label="Font color"
						active={Boolean(marks.color)}
						open={menu === "color"}
						onOpenChange={(open) => setMenu(open ? "color" : null)}
						trigger={
							<span className="flex flex-col items-center leading-none">
								<span
									className="text-[13px] font-bold"
									style={{
										color: marks.color || "var(--card-foreground)",
									}}
								>
									A
								</span>
								<span
									className="mt-px h-[3px] w-3.5 rounded-[1px]"
									style={{
										background: marks.color || "var(--card-foreground)",
									}}
								/>
							</span>
						}
					>
						<p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
							Font color
						</p>
						<div className="flex flex-wrap gap-1.5">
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
									onClick={() => {
										runFormat(() =>
											document.execCommand("foreColor", false, swatch.value),
										);
										setMenu(null);
									}}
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
										setMenu(null);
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
					</FormatPopover>
					<FormatPopover
						label="Highlight"
						active={Boolean(marks.highlight)}
						open={menu === "highlight"}
						onOpenChange={(open) => setMenu(open ? "highlight" : null)}
						trigger={
							<span className="flex flex-col items-center leading-none">
								<Highlighter className="h-3.5 w-3.5" />
								<span
									className="mt-px h-[3px] w-3.5 rounded-[1px]"
									style={{
										background: marks.highlight || "transparent",
										boxShadow: marks.highlight
											? undefined
											: "inset 0 0 0 1px var(--border)",
									}}
								/>
							</span>
						}
					>
						<p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
							Highlight
						</p>
						<div className="flex flex-wrap items-center gap-1.5">
							{BODY_HIGHLIGHT_COLORS.map((swatch) => (
								<button
									key={swatch.value}
									type="button"
									title={swatch.label}
									aria-label={swatch.label}
									aria-pressed={marks.highlight === swatch.value}
									className={cn(
										"h-6 w-6 shrink-0 rounded-sm border border-black/10 shadow-sm",
										marks.highlight === swatch.value
											? "ring-2 ring-ring ring-offset-1 ring-offset-background"
											: "hover:scale-105",
									)}
									style={{ background: swatch.value }}
									onClick={() => {
										runFormat(() => applyHighlight(swatch.value));
										setMenu(null);
									}}
								/>
							))}
							<label
								className="relative h-6 w-6 shrink-0 overflow-hidden rounded-sm border border-dashed border-input shadow-sm"
								title="Custom highlight"
							>
								<span className="sr-only">Custom highlight</span>
								<input
									type="color"
									value={marks.highlight || "#ffe566"}
									aria-label="Custom highlight"
									className="absolute inset-0 cursor-pointer opacity-0"
									onMouseDown={(event) => {
										event.stopPropagation();
										saveRange(rootRef.current, savedRange);
									}}
									onChange={(event) => {
										const color = normalizeColor(event.target.value);
										if (!color) return;
										runFormat(() => applyHighlight(color));
										setMenu(null);
									}}
								/>
								<span
									className="pointer-events-none block h-full w-full"
									style={{
										background:
											"linear-gradient(135deg, #ffe566, #ffd0bf, #b6eed9, #cfd5f5)",
									}}
								/>
							</label>
							<button
								type="button"
								title="Clear highlight"
								aria-label="Clear highlight"
								className="inline-flex h-6 items-center justify-center rounded-sm border border-input px-1.5 text-[10px] font-medium text-muted-foreground hover:bg-background hover:text-foreground"
								onClick={() => {
									runFormat(() => applyHighlight(null));
									setMenu(null);
								}}
							>
								None
							</button>
						</div>
					</FormatPopover>
					<FormatPopover
						label="Insert link"
						active={Boolean(marks.href)}
						open={menu === "link"}
						onOpenChange={(open) => {
							if (open) {
								setLinkHref(
									marks.href || selectedTextAsHref(rootRef.current) || "",
								);
								setMenu("link");
								return;
							}
							setMenu(null);
						}}
						trigger={<Link />}
						panelClassName="w-64"
					>
						<p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
							Link
						</p>
						<Input
							type="url"
							value={linkHref}
							autoFocus
							onChange={(event) => setLinkHref(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === "Enter") {
									event.preventDefault();
									applyLinkFromMenu();
								}
							}}
							placeholder="https:// or name@email.com"
							aria-label="Link address"
							className="h-8 bg-card text-xs"
						/>
						<div className="mt-2 flex justify-end gap-1.5">
							{marks.href ? (
								<button
									type="button"
									className="inline-flex h-7 items-center rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-background hover:text-foreground"
									onClick={() => {
										runFormat(() => document.execCommand("unlink"));
										setMenu(null);
									}}
								>
									Remove
								</button>
							) : null}
							<button
								type="button"
								className="inline-flex h-7 items-center rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground hover:bg-[var(--brand-orange-dark)]"
								onClick={applyLinkFromMenu}
							>
								Apply
							</button>
						</div>
					</FormatPopover>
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
					"box-border min-h-48 w-full overflow-x-hidden overflow-y-auto bg-card py-2 outline-none",
					"whitespace-pre-wrap break-words text-card-foreground [&_a]:text-[var(--brand-indigo-fg)] [&_a]:underline",
				)}
				style={{
					paddingLeft: EDITOR_PAD_X_PX,
					paddingRight: EDITOR_PAD_X_PX,
					fontFamily: EMAIL_FONT,
					fontSize: `${EMAIL_BODY_SIZE_PX}px`,
					lineHeight: `${EMAIL_BODY_LINE_PX}px`,
					color: "var(--card-foreground)",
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
					const target = event.target as HTMLElement;
					if (target.closest("a")) event.preventDefault();
					const image = target.closest("[data-body-image]");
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
	buttonRef,
}: {
	label: string;
	active: boolean;
	onClick: () => void;
	children: ReactNode;
	buttonRef?: { current: HTMLButtonElement | null };
}) {
	return (
		<button
			ref={buttonRef}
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

function FormatPopover({
	label,
	active = false,
	open,
	onOpenChange,
	trigger,
	children,
	panelClassName,
}: {
	label: string;
	active?: boolean;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	trigger: ReactNode;
	children: ReactNode;
	panelClassName?: string;
}) {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState({ top: 0, left: 0 });

	useLayoutEffect(() => {
		if (!open || !buttonRef.current) return;
		const rect = buttonRef.current.getBoundingClientRect();
		const width = panelClassName?.includes("w-64") ? 256 : 220;
		setPos({
			top: rect.bottom + 4,
			left: Math.min(rect.left, Math.max(8, window.innerWidth - width - 8)),
		});
	}, [open, panelClassName]);

	useEffect(() => {
		if (!open) return;
		function onDoc(event: MouseEvent) {
			const node = event.target as Node;
			if (
				buttonRef.current?.contains(node) ||
				panelRef.current?.contains(node)
			) {
				return;
			}
			onOpenChange(false);
		}
		function onKey(event: KeyboardEvent) {
			if (event.key === "Escape") onOpenChange(false);
		}
		document.addEventListener("mousedown", onDoc);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", onDoc);
			document.removeEventListener("keydown", onKey);
		};
	}, [open, onOpenChange]);

	return (
		<>
			<FormatToggle
				label={label}
				active={active || open}
				buttonRef={buttonRef}
				onClick={() => onOpenChange(!open)}
			>
				{trigger}
			</FormatToggle>
			{open
				? createPortal(
						<div
							ref={panelRef}
							role="dialog"
							aria-label={label}
							className={cn(
								"fixed z-[80] rounded-md border border-border bg-popover p-2.5 text-popover-foreground shadow-md",
								panelClassName,
							)}
							style={{ top: pos.top, left: pos.left }}
						>
							{children}
						</div>,
						document.body,
					)
				: null}
		</>
	);
}

function readMarks(root: HTMLElement, selection: Selection): EditorMarks {
	try {
		return {
			bold: document.queryCommandState("bold"),
			italic: document.queryCommandState("italic"),
			underline: document.queryCommandState("underline"),
			color: readInlineColor(root, selection),
			highlight: readInlineHighlight(root, selection),
			href: readInlineHref(root, selection),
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

function readInlineHighlight(root: HTMLElement, selection: Selection) {
	let current = formatAncestor(root, selection);
	while (current && current !== root) {
		const highlight = normalizeColor(current.style.backgroundColor);
		if (highlight) return highlight;
		current = current.parentElement;
	}
	return "";
}

function readInlineHref(root: HTMLElement, selection: Selection) {
	let current = formatAncestor(root, selection);
	while (current && current !== root) {
		if (current.tagName === "A") {
			return sanitizeHref(current.getAttribute("href")) ?? "";
		}
		current = current.parentElement;
	}
	return "";
}

function selectedTextAsHref(root: HTMLElement | null) {
	if (!root) return "";
	const selection = window.getSelection();
	if (
		!selection ||
		!selection.anchorNode ||
		!root.contains(selection.anchorNode)
	) {
		return "";
	}
	return sanitizeHref(selection.toString().trim()) ?? "";
}

function applyLink(root: HTMLElement | null, href: string) {
	if (!root) return;
	const selection = window.getSelection();
	if (!selection?.rangeCount || selection.isCollapsed) {
		const label = href.replace(/^mailto:/, "");
		document.execCommand(
			"insertHTML",
			false,
			`<a href="${escapeHtml(href)}" style="color:#24338a;text-decoration:underline">${escapeHtml(label)}</a>`,
		);
		return;
	}
	document.execCommand("createLink", false, href);
	for (const node of root.querySelectorAll("a[href]")) {
		if (!(node instanceof HTMLAnchorElement)) continue;
		if (sanitizeHref(node.getAttribute("href")) !== href) continue;
		if (!node.style.color) node.style.color = "#24338a";
		if (!node.style.textDecoration) node.style.textDecoration = "underline";
	}
}

function applyHighlight(color: string | null) {
	const value = color || "transparent";
	if (!document.execCommand("hiliteColor", false, value)) {
		document.execCommand("backColor", false, value);
	}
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

function rememberImageHeight(img: HTMLImageElement, wrap: HTMLElement) {
	const width = Number(wrap.dataset.width);
	const height = imageHeightForWidth(
		width,
		img.naturalWidth,
		img.naturalHeight,
	);
	if (!height) return false;
	const previous = wrap.dataset.height;
	wrap.dataset.height = String(height);
	return previous !== wrap.dataset.height;
}

function createImageNode({
	alt,
	token,
	displaySrc,
	width,
	height,
	onResizeEnd,
}: {
	alt: string;
	token: string;
	displaySrc: string;
	width: number;
	height?: number;
	onResizeEnd: () => void;
}) {
	const wrap = document.createElement("span");
	wrap.dataset.bodyImage = "true";
	wrap.dataset.src = token;
	wrap.dataset.alt = alt;
	wrap.dataset.width = String(width);
	if (height) wrap.dataset.height = String(height);
	wrap.contentEditable = "false";
	wrap.className = "relative my-2 mx-auto block w-fit max-w-full select-none";

	const img = document.createElement("img");
	img.alt = alt;
	img.draggable = false;
	img.style.width = `${width}px`;
	img.style.maxWidth = "100%";
	img.style.height = "auto";
	img.style.boxSizing = "border-box";
	const publishHeight = () => {
		if (!rememberImageHeight(img, wrap)) return;
		queueMicrotask(onResizeEnd);
	};
	img.addEventListener("load", publishHeight);
	img.src = displaySrc;
	if (img.complete) publishHeight();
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
			rememberImageHeight(img, wrap);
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
			const height = Number(el.dataset.height);
			out += imageMarkdown(
				el.dataset.alt || "image",
				el.dataset.src || "",
				Number.isFinite(width) ? width : undefined,
				Number.isFinite(height) ? height : undefined,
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
		if (/^(B|STRONG|I|EM|U|SPAN|FONT|MARK|A)$/.test(el.tagName)) {
			const marks = marksFromElement(el);
			if (el.tagName === "A") {
				const href = sanitizeHref(el.getAttribute("href"));
				if (href) marks.href = href;
			}
			out += wrapWithMarks(serializeChildren(el), marks);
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
