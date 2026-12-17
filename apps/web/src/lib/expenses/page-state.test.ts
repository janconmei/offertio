import { describe, expect, it } from 'vitest';
import { expensesHref, parseYearParam, readExpanded, writeExpanded } from './page-state';

describe('parseYearParam()', () => {
	it('takes a plausible year up to the current one', () => {
		expect(parseYearParam('2025', 2026)).toBe(2025);
		expect(parseYearParam('2026', 2026)).toBe(2026);
	});

	it('falls back to the current year for anything else', () => {
		for (const value of [null, '', 'abc', '20255', '1999', '2027'])
			expect(parseYearParam(value, 2026)).toBe(2026);
	});
});

describe('expensesHref()', () => {
	it('keeps only what is set', () => {
		expect(expensesHref({})).toBe('/ausgaben');
		expect(expensesHref({ monat: '2026-03-01' })).toBe('/ausgaben?monat=2026-03-01');
		expect(expensesHref({ monat: '2026-03-01', jahr: 2025 })).toBe(
			'/ausgaben?monat=2026-03-01&jahr=2025'
		);
	});
});

const fakeStorage = (initial: Record<string, string> = {}) => {
	const values = new Map(Object.entries(initial));
	return {
		values,
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value)
	};
};

describe('readExpanded()', () => {
	it('uses the stored choice whatever the width', () => {
		expect(readExpanded(fakeStorage({ k: 'false' }), 'k', false)).toBe(false);
		expect(readExpanded(fakeStorage({ k: 'true' }), 'k', true)).toBe(true);
	});

	it('starts collapsed on narrow screens and open on wide ones', () => {
		expect(readExpanded(fakeStorage(), 'k', true)).toBe(false);
		expect(readExpanded(fakeStorage(), 'k', false)).toBe(true);
	});

	it('survives blocked storage', () => {
		const blocked = {
			getItem: () => {
				throw new Error('denied');
			},
			setItem: () => {
				throw new Error('denied');
			}
		};
		expect(readExpanded(blocked, 'k', false)).toBe(true);
		expect(() => writeExpanded(blocked, 'k', true)).not.toThrow();
	});
});

describe('writeExpanded()', () => {
	it('stores the choice as text', () => {
		const storage = fakeStorage();
		writeExpanded(storage, 'k', false);
		expect(storage.values.get('k')).toBe('false');
	});
});
