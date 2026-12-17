import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const staticDir = resolve(import.meta.dirname, '../../static');
const appHtml = readFileSync(resolve(import.meta.dirname, '../app.html'), 'utf8');
const manifest = JSON.parse(readFileSync(resolve(staticDir, 'manifest.json'), 'utf8')) as {
	display: string;
	start_url: string;
	icons: { src: string; sizes: string }[];
};

describe('installing as an app', () => {
	it('opens standalone at the start page', () => {
		expect(manifest.display).toBe('standalone');
		expect(manifest.start_url).toBe('/');
	});

	it('ships the icons it names', () => {
		expect(manifest.icons.map((i) => i.sizes)).toEqual(['192x192', '512x512']);
		for (const icon of manifest.icons)
			expect(existsSync(resolve(staticDir, icon.src.slice(1)))).toBe(true);
		expect(existsSync(resolve(staticDir, 'apple-touch-icon.png'))).toBe(true);
	});

	it('is linked from the page head', () => {
		expect(appHtml).toContain('rel="manifest"');
		expect(appHtml).toContain('rel="apple-touch-icon"');
	});
});
