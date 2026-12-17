import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	cachedOnboarded,
	cachedScope,
	cachedUser,
	clearSessionCache,
	rememberOnboarded,
	rememberScope,
	rememberUser
} from './session-cache';

describe('session cache', () => {
	it('returns what was remembered and keys users by token', () => {
		clearSessionCache();
		expect(cachedUser('tok-a')).toBeNull();
		rememberUser('tok-a', { id: 'u1', email: 'a@b.ch' });
		expect(cachedUser('tok-a')).toEqual({ id: 'u1', email: 'a@b.ch' });
		expect(cachedUser('tok-b')).toBeNull();
		rememberScope('u1', { organisationId: 'o1', memberId: 'm1' });
		expect(cachedScope('u1')).toEqual({ organisationId: 'o1', memberId: 'm1' });
		clearSessionCache();
		expect(cachedScope('u1')).toBeNull();
	});

	it('remembers that a user is past onboarding', () => {
		clearSessionCache();
		expect(cachedOnboarded('u1')).toBe(false);
		rememberOnboarded('u1');
		expect(cachedOnboarded('u1')).toBe(true);
		clearSessionCache();
		expect(cachedOnboarded('u1')).toBe(false);
	});

	it('forgets a user after the TTL', () => {
		vi.useFakeTimers();
		clearSessionCache();
		rememberUser('tok-ttl', { id: 'u1', email: null });
		vi.advanceTimersByTime(59_000);
		expect(cachedUser('tok-ttl')).not.toBeNull();
		vi.advanceTimersByTime(2_000);
		expect(cachedUser('tok-ttl')).toBeNull();
		vi.useRealTimers();
	});
});
