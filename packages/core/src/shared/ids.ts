import type { Brand } from './brand';

export type Uuid = string & Brand<'Uuid'>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is Uuid {
	return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function uuid(value: string): Uuid {
	if (!isUuid(value)) throw new TypeError(`Not a UUID: ${value}`);
	return value;
}

type RandomSource = { getRandomValues<T extends ArrayBufferView>(array: T): T };

function randomSource(): RandomSource {
	const source = (globalThis as { crypto?: RandomSource }).crypto;
	if (!source) throw new Error('Web Crypto is not available in this runtime');
	return source;
}

/**
 * RFC 9562 UUID v7: 48-bit Unix millisecond timestamp, version 7, 74 random bits.
 * Time-ordered so clients can mint ids offline while keeping index locality.
 */
export function uuidV7(nowMs: number = Date.now(), random: RandomSource = randomSource()): Uuid {
	const bytes = new Uint8Array(16);
	random.getRandomValues(bytes);

	const ts = BigInt(nowMs);
	bytes[0] = Number((ts >> 40n) & 0xffn);
	bytes[1] = Number((ts >> 32n) & 0xffn);
	bytes[2] = Number((ts >> 24n) & 0xffn);
	bytes[3] = Number((ts >> 16n) & 0xffn);
	bytes[4] = Number((ts >> 8n) & 0xffn);
	bytes[5] = Number(ts & 0xffn);

	bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70; // version 7
	bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // variant 10xx

	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` as Uuid;
}

/** Milliseconds since the Unix epoch encoded in a v7 uuid. */
export function uuidV7Timestamp(id: string): number {
	return Number.parseInt(id.replace(/-/g, '').slice(0, 12), 16);
}
