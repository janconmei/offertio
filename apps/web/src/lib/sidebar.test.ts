import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

function fakeStorage(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return {
		values,
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value)
	};
}

function fakeDocument(attribute?: string) {
	const dataset: Record<string, string> = attribute ? { sidebar: attribute } : {};
	return { documentElement: { dataset } };
}

/** The module reads the document when it loads, like the theme module. */
async function load(options: { document?: unknown; storage?: unknown }) {
	vi.resetModules();
	if (options.document) vi.stubGlobal('document', options.document);
	if (options.storage) vi.stubGlobal('localStorage', options.storage);
	return import('./sidebar.svelte');
}

afterEach(() => vi.unstubAllGlobals());

describe('sidebar state', () => {
	it('starts expanded on the server, where no document exists', async () => {
		const { sidebar } = await load({});
		expect(sidebar.collapsed).toBe(false);
	});

	it('starts from what app.html applied before the first paint', async () => {
		const { sidebar } = await load({ document: fakeDocument('collapsed') });
		expect(sidebar.collapsed).toBe(true);
	});

	it('remembers the choice and marks the document on toggle', async () => {
		const storage = fakeStorage();
		const document = fakeDocument();
		const { SIDEBAR_KEY, sidebar, toggleSidebar } = await load({ document, storage });

		toggleSidebar();
		expect(sidebar.collapsed).toBe(true);
		expect(document.documentElement.dataset['sidebar']).toBe('collapsed');
		expect(storage.values.get(SIDEBAR_KEY)).toBe('true');

		toggleSidebar();
		expect(sidebar.collapsed).toBe(false);
		expect(document.documentElement.dataset['sidebar']).toBeUndefined();
		expect(storage.values.get(SIDEBAR_KEY)).toBe('false');
	});

	it('still toggles for this page view when storage is unavailable', async () => {
		const document = fakeDocument();
		const { sidebar, toggleSidebar } = await load({
			document,
			storage: {
				getItem: () => null,
				setItem: () => {
					throw new Error('denied');
				}
			}
		});
		expect(() => toggleSidebar()).not.toThrow();
		expect(sidebar.collapsed).toBe(true);
		expect(document.documentElement.dataset['sidebar']).toBe('collapsed');
	});
});

describe('first paint', () => {
	const inlineScript = () => {
		const html = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
		return [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!).join('\n');
	};

	function run(storage: unknown) {
		const document = {
			documentElement: {
				dataset: {} as Record<string, string>,
				classList: { add: () => undefined },
				style: {}
			}
		};
		const window = { matchMedia: () => ({ matches: false }) };
		new Function('localStorage', 'document', 'window', inlineScript())(storage, document, window);
		return document.documentElement.dataset;
	}

	it('applies the key the module writes', async () => {
		const { SIDEBAR_KEY } = await load({});
		expect(run(fakeStorage({ [SIDEBAR_KEY]: 'true' }))['sidebar']).toBe('collapsed');
		expect(run(fakeStorage({ [SIDEBAR_KEY]: 'false' }))['sidebar']).toBeUndefined();
		expect(run(fakeStorage())['sidebar']).toBeUndefined();
	});

	it('survives storage that throws', () => {
		const dataset = run({
			getItem: () => {
				throw new Error('denied');
			}
		});
		expect(dataset['sidebar']).toBeUndefined();
	});
});
