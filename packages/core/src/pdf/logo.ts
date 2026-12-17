import { inflateSync } from 'node:zlib';

/** About 4000 × 4000. Decoding needs several bytes of memory per pixel. */
export const MAX_LOGO_PIXELS = 16_000_000;

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS = [1, 2, 4, 8, 16];
/** Adam7: x and y offset, x and y step of each pass. */
const PASSES = [
	[0, 0, 8, 8],
	[4, 0, 8, 8],
	[0, 4, 4, 8],
	[2, 0, 4, 4],
	[0, 2, 2, 4],
	[1, 0, 2, 2],
	[0, 1, 1, 2]
] as const;

/**
 * Whether PDFKit can decode this PNG. Its decoder works in a callback of its own, where an
 * error on damaged data cannot be caught and ends the whole process, and it allocates
 * whatever size the header claims. So the picture is unpacked here first, with a limit.
 */
export function isDrawablePng(bytes: Uint8Array): boolean {
	const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (data.length < 33 || SIGNATURE.some((byte, i) => data[i] !== byte)) return false;
	if (data.toString('latin1', 12, 16) !== 'IHDR') return false;
	const width = data.readUInt32BE(16);
	const height = data.readUInt32BE(20);
	const depth = data[24]!;
	const channels = CHANNELS[data[25]!];
	const interlace = data[28]!;
	if (!channels || !DEPTHS.includes(depth) || interlace > 1) return false;
	if (width === 0 || height === 0 || width * height > MAX_LOGO_PIXELS) return false;

	const packed: Buffer[] = [];
	let ended = false;
	for (let at = 8; at + 12 <= data.length && !ended;) {
		const length = data.readUInt32BE(at);
		const type = data.toString('latin1', at + 4, at + 8);
		if (at + 12 + length > data.length) return false;
		if (type === 'IDAT') packed.push(data.subarray(at + 8, at + 8 + length));
		ended = type === 'IEND';
		at += 12 + length;
	}
	if (!ended || packed.length === 0) return false;

	// Each row is one filter byte (0 to 4) and the packed pixels.
	const rows = (w: number, h: number) =>
		w === 0 || h === 0 ? [] : [{ size: 1 + Math.ceil((w * channels * depth) / 8), count: h }];
	const layout =
		interlace === 0
			? rows(width, height)
			: PASSES.flatMap(([x, y, dx, dy]) =>
					rows(Math.ceil((width - x) / dx), Math.ceil((height - y) / dy))
				);
	const expected = layout.reduce((sum, { size, count }) => sum + size * count, 0);
	let pixels: Buffer;
	try {
		pixels = inflateSync(Buffer.concat(packed), { maxOutputLength: expected });
	} catch {
		return false;
	}
	if (pixels.length !== expected) return false;
	let at = 0;
	for (const { size, count } of layout)
		for (let row = 0; row < count; row += 1, at += size) if (pixels[at]! > 4) return false;
	return true;
}

/** Draws the logo if it can be read; an unreadable one must never break a document. */
export function drawLogo(
	doc: PDFKit.PDFDocument,
	logo: Uint8Array,
	x: number,
	y: number,
	fit: [number, number]
): boolean {
	if (logo[0] === SIGNATURE[0] && !isDrawablePng(logo)) return false;
	try {
		doc.image(Buffer.from(logo), x, y, { fit });
		return true;
	} catch {
		return false;
	}
}
