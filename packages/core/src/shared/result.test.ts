import { describe, expect, it } from 'vitest';
import { domainError, err, isErr, isOk, ok, unwrap } from './result';

describe('Result', () => {
	it('distinguishes ok from err', () => {
		const good = ok(42);
		const bad = err(domainError('not_found', 'missing'));
		expect(isOk(good)).toBe(true);
		expect(isErr(good)).toBe(false);
		expect(isOk(bad)).toBe(false);
		expect(isErr(bad)).toBe(true);
	});

	it('unwraps values and throws on errors', () => {
		expect(unwrap(ok('x'))).toBe('x');
		expect(() => unwrap(err(domainError('conflict', 'nope')))).toThrow(/conflict/);
	});

	it('omits details when none are given', () => {
		expect(domainError('validation', 'bad')).toEqual({ code: 'validation', message: 'bad' });
		expect(domainError('validation', 'bad', { field: 'name' })).toEqual({
			code: 'validation',
			message: 'bad',
			details: { field: 'name' }
		});
	});
});
