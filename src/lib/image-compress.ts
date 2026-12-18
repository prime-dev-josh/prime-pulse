import {
	BODY_IMAGE_ACCEPT,
	EMAIL_BODY_WIDTH,
	MAX_BODY_IMAGE_BYTES,
} from "#/lib/email-body";

declare module "gifsicle-wasm-browser" {
	const gifsicle: Gifsicle;
	export default gifsicle;
}

/** Binary size that still fits in a 256 KB Service Bus message after base64. */
const TARGET_BYTES = 140 * 1024;
const QUEUE_LIMIT_BYTES = 180 * 1024;
const GIF_LOSSY = [0, 30, 60, 100, 160];

const ALLOWED = new Set(BODY_IMAGE_ACCEPT.split(","));

type Gifsicle = {
	run: (options: {
		input: Array<{ file: Blob; name: string }>;
		command: string[];
	}) => Promise<File[]>;
};

export async function compressBodyImage(file: File): Promise<{
	file: File;
	originalBytes: number;
	storedBytes: number;
}> {
	if (!ALLOWED.has(file.type)) {
		throw new Error("Use a GIF, PNG, JPEG, or WebP");
	}
	if (file.size > MAX_BODY_IMAGE_BYTES) {
		throw new Error("Keep images and GIFs under 1.5 MB");
	}
	const prepared =
		file.type === "image/gif"
			? await compressGif(file)
			: await compressStill(file);
	if (prepared.size > QUEUE_LIMIT_BYTES) {
		throw new Error(
			`${displayName(file.name)} is still ${kb(prepared.size)} after compression. Use a smaller file or an image link.`,
		);
	}
	return {
		file: prepared,
		originalBytes: file.size,
		storedBytes: prepared.size,
	};
}

async function compressGif(file: File): Promise<File> {
	const size = await imageSize(file);
	if (file.size <= TARGET_BYTES && size.width <= EMAIL_BODY_WIDTH) return file;
	const gifsicle = (await import("gifsicle-wasm-browser")).default;
	let best = file;
	for (const lossy of GIF_LOSSY) {
		const command = [
			`-O2${lossy ? ` --lossy=${lossy}` : ""} --resize-fit-width ${EMAIL_BODY_WIDTH} in.gif -o /out/out.gif`,
		];
		const output = await gifsicle.run({
			input: [{ file: best, name: "in.gif" }],
			command,
		});
		const next = output[0];
		if (next && next.size > 0 && next.size < best.size) best = next;
		if (best.size <= TARGET_BYTES) break;
	}
	if (best === file) return file;
	return new File([best], renamed(file.name, "gif"), { type: "image/gif" });
}

async function compressStill(file: File): Promise<File> {
	const bitmap = await createImageBitmap(file);
	try {
		const scale = Math.min(1, EMAIL_BODY_WIDTH / bitmap.width);
		const width = Math.max(1, Math.round(bitmap.width * scale));
		const height = Math.max(1, Math.round(bitmap.height * scale));
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext("2d", { willReadFrequently: true });
		if (!context) throw new Error("Could not compress that image");
		context.drawImage(bitmap, 0, 0, width, height);
		const keepAlpha = usesAlpha(context, width, height);
		const encoded = keepAlpha
			? await canvasBlob(canvas, "image/png")
			: await smallestJpeg(canvas);
		if (encoded.size >= file.size) return file;
		const type = encoded.type || (keepAlpha ? "image/png" : "image/jpeg");
		return new File(
			[encoded],
			renamed(file.name, type === "image/png" ? "png" : "jpg"),
			{
				type,
			},
		);
	} finally {
		bitmap.close();
	}
}

async function smallestJpeg(canvas: HTMLCanvasElement) {
	let best = await canvasBlob(canvas, "image/jpeg", 0.82);
	for (const quality of [0.7, 0.55, 0.42]) {
		if (best.size <= TARGET_BYTES) break;
		const next = await canvasBlob(canvas, "image/jpeg", quality);
		if (next.size < best.size) best = next;
	}
	return best;
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
	return new Promise<Blob>((resolve, reject) => {
		canvas.toBlob(
			(blob) => {
				if (blob) resolve(blob);
				else reject(new Error("Could not compress that image"));
			},
			type,
			quality,
		);
	});
}

function usesAlpha(
	context: CanvasRenderingContext2D,
	width: number,
	height: number,
) {
	const pixels = context.getImageData(0, 0, width, height).data;
	const step = Math.max(4, Math.floor(pixels.length / (4 * 4000)) * 4);
	for (let index = 3; index < pixels.length; index += step) {
		if ((pixels[index] ?? 255) < 250) return true;
	}
	return false;
}

async function imageSize(file: Blob) {
	const bitmap = await createImageBitmap(file);
	const size = { width: bitmap.width, height: bitmap.height };
	bitmap.close();
	return size;
}

function renamed(fileName: string, extension: string) {
	const base = fileName.replace(/\.[^.]+$/, "").trim() || "image";
	return `${base}.${extension}`;
}

function displayName(fileName: string) {
	return fileName.replace(/\.[^.]+$/, "").trim() || "Image";
}

function kb(bytes: number) {
	return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
