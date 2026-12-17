/**
 * Per-process token buckets keyed by user: a cheap brake on abuse of an
 * authenticated account (mutations, PDF rendering, uploads). Not a substitute
 * for a platform rate limit, but it keeps one account from saturating a function.
 */
interface Bucket {
	tokens: number;
	refilledAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 2000;

export interface RateLimit {
	capacity: number;
	/** Tokens added per second. */
	refillPerSecond: number;
}

export const LIMITS = {
	mutation: { capacity: 60, refillPerSecond: 1 },
	pdf: { capacity: 20, refillPerSecond: 0.2 },
	upload: { capacity: 10, refillPerSecond: 0.05 },
	/** Together with the daily quota (core): an account must not become a mail relay. */
	mail: { capacity: 10, refillPerSecond: 0.1 },
	feedback: { capacity: 5, refillPerSecond: 0.01 }
} as const satisfies Record<string, RateLimit>;

/** Returns true when the call may proceed; false when the bucket for this key is empty. */
export function allow(key: string, limit: RateLimit, now = Date.now()): boolean {
	let bucket = buckets.get(key);
	if (!bucket) {
		if (buckets.size >= MAX_KEYS) buckets.delete(buckets.keys().next().value as string);
		bucket = { tokens: limit.capacity, refilledAt: now };
		buckets.set(key, bucket);
	}
	const elapsed = (now - bucket.refilledAt) / 1000;
	bucket.tokens = Math.min(limit.capacity, bucket.tokens + elapsed * limit.refillPerSecond);
	bucket.refilledAt = now;
	if (bucket.tokens < 1) return false;
	bucket.tokens -= 1;
	return true;
}

export function clearRateLimits(): void {
	buckets.clear();
}
