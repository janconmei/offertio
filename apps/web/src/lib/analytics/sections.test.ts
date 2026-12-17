import { describe, expect, it } from 'vitest';
import {
	DEFAULT_PREFS,
	SECTION_IDS,
	createSectionStore,
	moveSection,
	parsePrefs,
	toggleCollapsed
} from './sections';

describe('section preferences', () => {
	it('starts in the default order, nothing collapsed', () => {
		expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
		expect(parsePrefs('kaputt')).toEqual(DEFAULT_PREFS);
	});

	it('keeps a stored order and collapsed list', () => {
		const stored = JSON.stringify({
			order: ['items', 'revenue', 'expenses', 'time', 'clients', 'pipeline'],
			collapsed: ['time']
		});
		const prefs = parsePrefs(stored);
		expect(prefs.order[0]).toBe('items');
		expect(prefs.collapsed).toEqual(['time']);
	});

	it('survives a future section list: unknown ids go, missing ones return at the end', () => {
		const prefs = parsePrefs(
			JSON.stringify({ order: ['items', 'gone', 'revenue'], collapsed: ['gone', 'items'] })
		);
		expect(prefs.order).toHaveLength(SECTION_IDS.length);
		expect(prefs.order.slice(0, 2)).toEqual(['items', 'revenue']);
		expect(prefs.collapsed).toEqual(['items']);
	});

	it('moves a section one place, stopping at the ends', () => {
		const order = [...SECTION_IDS];
		expect(moveSection(order, 'expenses', -1).slice(0, 2)).toEqual(['expenses', 'revenue']);
		expect(moveSection(order, 'revenue', -1)).toEqual(order);
		expect(moveSection(order, 'items', 1)).toEqual(order);
	});

	it('toggles the collapsed state of one section', () => {
		const collapsed = toggleCollapsed(DEFAULT_PREFS, 'time');
		expect(collapsed.collapsed).toEqual(['time']);
		expect(toggleCollapsed(collapsed, 'time').collapsed).toEqual([]);
	});

	it('reads and writes through the storage, surviving one that throws', () => {
		const values = new Map<string, string>();
		const store = createSectionStore(() => ({
			getItem: (key) => values.get(key) ?? null,
			setItem: (key, value) => void values.set(key, value)
		}));
		store.write(toggleCollapsed(DEFAULT_PREFS, 'items'));
		expect(store.read().collapsed).toEqual(['items']);

		const broken = createSectionStore(() => {
			throw new Error('blocked');
		});
		expect(broken.read()).toEqual(DEFAULT_PREFS);
		expect(() => broken.write(DEFAULT_PREFS)).not.toThrow();
	});
});
