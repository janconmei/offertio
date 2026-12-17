/** Layout and colors of the charts; plain CSS and SVG, no chart library. */
export interface ValueRow {
	name: string;
	value: number;
}

export interface TreemapTile extends ValueRow {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Tiles are laid out on TREEMAP_WIDTH x 100 and rendered as percentages of it. */
export const TREEMAP_WIDTH = 160;

/** Squarified treemap: strips along the shorter side, keeping tiles close to square. */
export function squarify(rows: readonly ValueRow[]): TreemapTile[] {
	const items = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
	const total = items.reduce((sum, r) => sum + r.value, 0);
	if (total === 0) return [];
	const scale = (TREEMAP_WIDTH * 100) / total;
	const areas = items.map((r) => ({ ...r, area: r.value * scale }));
	const worst = (strip: { area: number }[], side: number) => {
		const sum = strip.reduce((s, r) => s + r.area, 0);
		const largest = Math.max(...strip.map((r) => r.area));
		const smallest = Math.min(...strip.map((r) => r.area));
		return Math.max((side * side * largest) / (sum * sum), (sum * sum) / (side * side * smallest));
	};

	const tiles: TreemapTile[] = [];
	let x = 0;
	let y = 0;
	let w = TREEMAP_WIDTH;
	let h = 100;
	let i = 0;
	while (i < areas.length) {
		const side = Math.min(w, h);
		const first = areas[i];
		if (!first) break;
		let strip = [first];
		let next = i + 1;
		for (; next < areas.length; next++) {
			const item = areas[next];
			if (!item) break;
			const candidate = [...strip, item];
			if (worst(candidate, side) > worst(strip, side)) break;
			strip = candidate;
		}
		const stripArea = strip.reduce((s, r) => s + r.area, 0);
		if (w >= h) {
			const stripWidth = stripArea / h;
			let cursor = y;
			for (const { name, value, area } of strip) {
				const height = area / stripWidth;
				tiles.push({ name, value, x, y: cursor, w: stripWidth, h: height });
				cursor += height;
			}
			x += stripWidth;
			w -= stripWidth;
		} else {
			const stripHeight = stripArea / w;
			let cursor = x;
			for (const { name, value, area } of strip) {
				const width = area / stripHeight;
				tiles.push({ name, value, x: cursor, y, w: width, h: stripHeight });
				cursor += width;
			}
			y += stripHeight;
			h -= stripHeight;
		}
		i = next;
	}
	return tiles;
}

/** The largest rows; anything beyond is summed up in one «Übrige». */
export function topWithRest(rows: readonly ValueRow[], limit: number): ValueRow[] {
	if (rows.length <= limit) return [...rows];
	const rest = rows.slice(limit).reduce((sum, r) => sum + r.value, 0);
	return [...rows.slice(0, limit), { name: 'Übrige', value: rest }];
}

const CHART_TOKENS = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5'];

/** The five chart tokens, then the same tones lighter for longer lists. */
export function segmentColor(index: number): string {
	const token = CHART_TOKENS[index % CHART_TOKENS.length] ?? '--chart-1';
	return index < CHART_TOKENS.length
		? `var(${token})`
		: `color-mix(in oklch, var(${token}) 55%, transparent)`;
}

export const STATUS_COLORS: Record<string, string> = {
	draft: 'var(--muted-foreground)',
	sent: 'var(--chart-2)',
	overdue: 'var(--destructive)',
	partially_paid: 'var(--chart-4)',
	paid: 'var(--chart-3)',
	cancelled: 'color-mix(in oklch, var(--muted-foreground) 45%, transparent)',
	accepted: 'var(--chart-3)',
	rejected: 'var(--destructive)',
	expired: 'var(--chart-4)'
};
