import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import { seedOrganisation, testScope } from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createExpense } from './expenses';
import {
	attachExpenseReceipt,
	detectMime,
	removeExpenseReceipt,
	removeOrganisationLogo,
	storedFileBytes,
	uploadOrganisationLogo
} from './uploads';

const scope = testScope();
/** One pixel. */
const PNG = new Uint8Array(
	Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
		'base64'
	)
);
const DAMAGED_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);

describe('uploads', () => {
	it('detects types by content', () => {
		expect(detectMime(PNG)).toBe('image/png');
		expect(detectMime(JPEG)).toBe('image/jpeg');
		expect(detectMime(PDF)).toBe('application/pdf');
		expect(detectMime(new Uint8Array([1, 2, 3, 4]))).toBeNull();
	});

	it('stores the logo, replaces an older one and refuses PDFs and non-admins', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		const first = unwrap(await uploadOrganisationLogo(ctx, scope, { bytes: PNG }));
		expect(first.organisation.logoFileId).toBe(first.file.id);
		expect(first.file.mime).toBe('image/png');
		const second = unwrap(await uploadOrganisationLogo(ctx, scope, { bytes: JPEG }));
		expect(await ctx.files.get(scope, first.file.id)).toBeNull();
		expect(unwrap(await storedFileBytes(ctx, scope, second.file.id)).bytes).toEqual(JPEG);
		expect((await uploadOrganisationLogo(ctx, scope, { bytes: PDF })).ok).toBe(false);
		expect((await uploadOrganisationLogo(ctx, scope, { bytes: DAMAGED_PNG })).ok).toBe(false);
		expect((await uploadOrganisationLogo(ctx, scope, { bytes: new Uint8Array(MAX) })).ok).toBe(
			false
		);

		const member = await ctx.repos.members.findById(scope, scope.memberId);
		await ctx.repos.members.update(scope, { ...member!, role: 'member' });
		expect((await uploadOrganisationLogo(ctx, scope, { bytes: PNG })).ok).toBe(false);
		await ctx.repos.members.update(scope, { ...member!, role: 'owner' });

		unwrap(await removeOrganisationLogo(ctx, scope));
		expect((await ctx.repos.organisations.findById(scope.organisationId))?.logoFileId).toBeNull();
		expect(await ctx.files.get(scope, second.file.id)).toBeNull();
	});

	it('attaches and removes expense receipts', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		const expense = unwrap(
			await createExpense(ctx, scope, {
				category: 'travel',
				vendor: 'SBB',
				description: 'Zug',
				amount: rappen(4500),
				date: isoDate('2026-03-01')
			})
		);
		const attached = unwrap(
			await attachExpenseReceipt(ctx, scope, {
				expenseId: expense.id,
				bytes: PDF,
				name: 'quittung.pdf'
			})
		);
		expect(attached.expense.receiptFileId).toBe(attached.file.id);
		expect(attached.file.kind).toBe('receipt');
		expect(
			(
				await attachExpenseReceipt(ctx, scope, {
					expenseId: expense.id,
					bytes: new Uint8Array([0])
				})
			).ok
		).toBe(false);
		unwrap(await removeExpenseReceipt(ctx, scope, { expenseId: expense.id }));
		expect((await ctx.repos.expenses.findById(scope, expense.id))?.receiptFileId).toBeNull();
		expect(await ctx.files.get(scope, attached.file.id)).toBeNull();
	});
});

const MAX = 2 * 1024 * 1024 + 1;
