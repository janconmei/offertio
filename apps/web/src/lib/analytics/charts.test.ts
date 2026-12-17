import { describe, expect, it } from 'vitest';
import { STATUS_COLORS, segmentColor, squarify, topWithRest, TREEMAP_WIDTH } from './charts';

describe('squarify', () => {
	const rows = [
		{ name: 'A', value: 60 },
		{ name: 'B', value: 30 },
		{ name: 'C', value: 10 }
	];

	it('fills the whole area, each tile sized by its value', () => {
		const tiles = squarify(rows);
		const area = tiles.reduce((sum, t) => sum + t.w * t.h, 0);
		expect(area).toBeCloseTo(TREEMAP_WIDTH * 100, 5);
		const a = tiles.find((t) => t.name === 'A');
		expect((a?.w ?? 0) * (a?.h ?? 0)).toBeCloseTo(TREEMAP_WIDTH * 60, 5);
	});

	it('keeps tiles inside the area', () => {
		for (const tile of squarify(rows)) {
			expect(tile.x + tile.w).toBeLessThanOrEqual(TREEMAP_WIDTH + 1e-6);
			expect(tile.y + tile.h).toBeLessThanOrEqual(100 + 1e-6);
		}
	});

	it('ignores values that cannot have an area', () => {
		expect(squarify([{ name: 'X', value: 0 }])).toEqual([]);
		expect(squarify([])).toEqual([]);
	});
});

describe('topWithRest', () => {
	it('adds what does not fit as one tile', () => {
		const rows = Array.from({ length: 5 }, (_, i) => ({ name: String(i), value: 5 - i }));
		expect(topWithRest(rows, 2)).toEqual([
			{ name: '0', value: 5 },
			{ name: '1', value: 4 },
			{ name: 'Übrige', value: 6 }
		]);
		expect(topWithRest(rows, 5)).toEqual(rows);
	});
});

describe('colors', () => {
	it('cycles through the chart tokens', () => {
		expect(segmentColor(0)).toBe('var(--chart-1)');
		expect(segmentColor(4)).toBe('var(--chart-5)');
		expect(segmentColor(5)).not.toBe(segmentColor(0));
		expect(segmentColor(100)).toMatch(/var\(--chart-|color-mix/);
	});

	it('gives every status the report can name a color', () => {
		for (const status of [
			'draft',
			'sent',
			'overdue',
			'partially_paid',
			'paid',
			'cancelled',
			'accepted',
			'rejected',
			'expired'
		])
			expect(STATUS_COLORS[status]).toBeTruthy();
	});
});
