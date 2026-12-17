/** Screenshots are shrunk in the browser: the whole request must stay under the host's body limit. */
export const MAX_EDGE = 1600;
export const MAX_IMAGE_BYTES = 900 * 1024;
export const MAX_IMAGES = 3;
const LOWEST_QUALITY = 0.4;

export function scaledSize(width: number, height: number): { width: number; height: number } {
	const ratio = Math.min(1, MAX_EDGE / Math.max(width, height));
	return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

export function shouldRetry(size: number, quality: number): boolean {
	return size > MAX_IMAGE_BYTES && quality > LOWEST_QUALITY;
}

/** A JPEG small enough to send, or null when the file is no readable image. */
export async function shrinkImage(file: File): Promise<Blob | null> {
	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(file);
	} catch {
		return null;
	}
	const { width, height } = scaledSize(bitmap.width, bitmap.height);
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	if (!context) return null;
	// JPEG has no transparency; without this, transparent areas of a PNG turn black.
	context.fillStyle = '#fff';
	context.fillRect(0, 0, width, height);
	context.drawImage(bitmap, 0, 0, width, height);
	bitmap.close();

	let quality = 0.82;
	for (;;) {
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, 'image/jpeg', quality)
		);
		if (!blob || !shouldRetry(blob.size, quality)) {
			return blob && blob.size <= MAX_IMAGE_BYTES ? blob : null;
		}
		quality -= 0.14;
	}
}

export async function toBase64(blob: Blob): Promise<string> {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let binary = '';
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(binary);
}
