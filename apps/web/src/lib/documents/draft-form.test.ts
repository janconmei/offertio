import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiDocument, DocumentLine } from '$lib/api/types';

const mocks = vi.hoisted(() => ({
	patch: vi.fn(),
	post: vi.fn(),
	confirm: vi.fn(),
	guard: null as null | ((navigation: unknown) => void)
}));

vi.mock('$app/navigation', () => ({
	beforeNavigate: (callback: (navigation: unknown) => void) => {
		mocks.guard = callback;
	},
	goto: vi.fn()
}));
vi.mock('$lib/confirm/confirm.svelte', () => ({ confirmDialog: mocks.confirm }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$lib/api/client', () => ({
	api: { patch: mocks.patch, post: mocks.post },
	ApiError: class extends Error {}
}));

const { DraftForm } = await import('./draft-form.svelte');

const document = {
	id: 'doc-1',
	type: 'offer',
	vatEnabled: true,
	issueDate: '2026-11-09',
	validUntil: '2026-12-09',
	intro: 'Guten Tag',
	notes: null,
	terms: null,
	discountPct: null,
	discountName: null
} as unknown as ApiDocument;

const line = {
	id: 'line-1',
	name: 'Beratung',
	description: null,
	quantity: 1,
	unit: 'hour',
	unitPrice: 12000,
	discountPct: null,
	vatRate: 8.1,
	lineTotal: 12000,
	catalogItemId: null,
	projectId: null
} as unknown as DocumentLine;

const navigate = (from: string, to: string | null, type = 'link') => {
	const cancel = vi.fn();
	mocks.guard!({
		from: { url: new URL(from, 'http://app.test') },
		to: to ? { url: new URL(to, 'http://app.test') } : null,
		type,
		cancel
	});
	return cancel;
};

const STEP = '/dokumente/p/d/assistent';

describe('DraftForm', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.patch.mockResolvedValue({ document, lines: [line] });
		mocks.confirm.mockResolvedValue(false);
	});

	it('seeds the fields from the loaded draft', () => {
		const form = new DraftForm({ document, lines: [line] });
		expect(form.intro).toBe('Guten Tag');
		expect(form.validUntil).toBe('2026-12-09');
		expect(form.lines[0]?.unitPrice).toBe('120.00');
		expect(form.saveState).toBe('saved');
	});

	it('flush sends pending changes and reports success', async () => {
		const form = new DraftForm({ document, lines: [line] });
		form.intro = 'Hallo';
		form.markDirty();
		await expect(form.flush()).resolves.toBe(true);
		expect(mocks.patch).toHaveBeenCalledTimes(1);
		expect(mocks.patch.mock.calls[0]?.[1]).toMatchObject({ intro: 'Hallo' });
		expect(form.saveState).toBe('saved');
	});

	it('does not save while a line has no name', async () => {
		const form = new DraftForm({ document, lines: [{ ...line, name: '' }] });
		form.markDirty();
		await expect(form.flush()).resolves.toBe(false);
		expect(mocks.patch).not.toHaveBeenCalled();
		expect(form.saveProblem).not.toBeNull();
	});

	it('a step change neither asks nor interrupts unsaved work', () => {
		const form = new DraftForm({ document, lines: [{ ...line, name: '' }] });
		form.guardLeaving();
		form.markDirty();
		const cancel = navigate(`${STEP}?schritt=positionen`, `${STEP}?schritt=details`);
		expect(cancel).not.toHaveBeenCalled();
		expect(mocks.confirm).not.toHaveBeenCalled();
		expect(form.saveState).toBe('dirty');
	});

	it('leaving the page with unsaved work asks first', () => {
		const form = new DraftForm({ document, lines: [{ ...line, name: '' }] });
		form.guardLeaving();
		form.markDirty();
		const cancel = navigate(STEP, '/dokumente/p');
		expect(cancel).toHaveBeenCalled();
		expect(mocks.confirm).toHaveBeenCalledTimes(1);
	});

	it('closing the tab with unsaved work is left to the browser', () => {
		const form = new DraftForm({ document, lines: [{ ...line, name: '' }] });
		form.guardLeaving();
		form.markDirty();
		const cancel = navigate(STEP, null, 'leave');
		expect(cancel).toHaveBeenCalled();
		expect(mocks.confirm).not.toHaveBeenCalled();
	});

	it('finalizing asks and does nothing when declined', async () => {
		const form = new DraftForm({ document, lines: [line] });
		await expect(form.finalize()).resolves.toBe(false);
		expect(mocks.confirm).toHaveBeenCalledTimes(1);
		expect(mocks.post).not.toHaveBeenCalled();
	});

	it('finalizes only after the confirmation', async () => {
		mocks.confirm.mockResolvedValue(true);
		mocks.post.mockResolvedValue({});
		const form = new DraftForm({ document, lines: [line] });
		await expect(form.finalize()).resolves.toBe(true);
		expect(mocks.post).toHaveBeenCalledWith('/documents/doc-1/finalize');
	});
});
