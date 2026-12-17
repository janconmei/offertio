import { crc32, deflateSync } from 'node:zlib';
import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { drawLogo, isDrawablePng } from './logo';

function chunk(type: string, data: Uint8Array): Buffer {
	const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
	const out = Buffer.alloc(body.length + 8);
	out.writeUInt32BE(data.length, 0);
	body.copy(out, 4);
	out.writeUInt32BE(crc32(body), body.length + 4);
	return out;
}

/** An RGBA picture; `pixels` replaces the compressed rows. */
function png(
	width: number,
	height: number,
	options: { pixels?: Uint8Array; interlace?: boolean } = {}
): Uint8Array {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 6, 0, 0, options.interlace ? 1 : 0], 8);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', options.pixels ?? deflateSync(Buffer.alloc(height * (1 + width * 4)))),
		chunk('IEND', Buffer.alloc(0))
	]);
}

async function render(logo: Uint8Array): Promise<{ drawn: boolean; bytes: number }> {
	const doc = new PDFDocument();
	let bytes = 0;
	doc.on('data', (part: Buffer) => (bytes += part.length));
	const drawn = drawLogo(doc, logo, 0, 0, [80, 60]);
	const done = new Promise((resolve) => doc.on('end', resolve));
	doc.end();
	await done;
	return { drawn, bytes };
}

describe('logo', () => {
	it('accepts a sound PNG, also an interlaced one', () => {
		expect(isDrawablePng(png(20, 10))).toBe(true);
		// 1 × 1 interlaced has a single pass with one row.
		expect(isDrawablePng(png(1, 1, { interlace: true }))).toBe(true);
	});

	it('refuses damaged data, short rows, unknown filters and cut files', () => {
		expect(isDrawablePng(png(20, 10, { pixels: Buffer.from('kein zlib') }))).toBe(false);
		expect(isDrawablePng(png(20, 10, { pixels: deflateSync(Buffer.alloc(5)) }))).toBe(false);
		expect(isDrawablePng(png(2, 1, { pixels: deflateSync(Buffer.alloc(9, 9)) }))).toBe(false);
		expect(isDrawablePng(png(20, 10).slice(0, 60))).toBe(false);
		expect(isDrawablePng(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
	});

	it('refuses a small file that unpacks to a huge picture', () => {
		expect(isDrawablePng(png(10_000, 10_000, { pixels: deflateSync(Buffer.alloc(10)) }))).toBe(
			false
		);
		expect(isDrawablePng(png(2, 2, { pixels: deflateSync(Buffer.alloc(1_000_000)) }))).toBe(false);
	});

	it('leaves a damaged logo out and still finishes the document', async () => {
		expect((await render(png(20, 10))).drawn).toBe(true);
		const damaged = await render(png(20, 10, { pixels: Buffer.from('kein zlib') }));
		expect(damaged.drawn).toBe(false);
		expect(damaged.bytes).toBeGreaterThan(0);
	});
});
