import type { Uuid } from '../shared/ids';
import { domainError, err, ok, type Result } from '../shared/result';
import type { Organisation } from '../entities/organisation';
import type { Expense } from '../expenses/expense';
import type { StoredFile } from '../crosscutting/files';
import type { Scope, UseCaseContext } from '../ports';
import { isDrawablePng } from '../pdf/logo';
import { touch } from './shared';

/**
 * Uploads are checked by content, not by the declared type: the first bytes decide
 * what a file is. Logos are PNG or JPEG only (PDFKit embeds nothing else, decision 12);
 * receipts may also be PDFs.
 */
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

export type DetectedMime = 'image/png' | 'image/jpeg' | 'application/pdf';

export function detectMime(bytes: Uint8Array): DetectedMime | null {
	if (
		bytes.length >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47
	)
		return 'image/png';
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
		return 'image/jpeg';
	if (
		bytes.length >= 4 &&
		bytes[0] === 0x25 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x44 &&
		bytes[3] === 0x46
	)
		return 'application/pdf';
	return null;
}

async function requireAdmin(ctx: UseCaseContext, scope: Scope): Promise<Result<Organisation>> {
	const member = await ctx.repos.members.findById(scope, scope.memberId);
	if (!member || member.role === 'member')
		return err(domainError('forbidden', 'Only owners and admins change the logo'));
	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));
	return ok(organisation);
}

export async function uploadOrganisationLogo(
	ctx: UseCaseContext,
	scope: Scope,
	input: { bytes: Uint8Array; name?: string }
): Promise<Result<{ organisation: Organisation; file: StoredFile }>> {
	const admin = await requireAdmin(ctx, scope);
	if (!admin.ok) return admin;
	const mime = detectMime(input.bytes);
	if (mime !== 'image/png' && mime !== 'image/jpeg')
		return err(domainError('validation', 'Das Logo muss ein PNG oder JPEG sein'));
	if (input.bytes.byteLength > MAX_LOGO_BYTES)
		return err(domainError('validation', 'Das Logo darf höchstens 2 MB gross sein'));
	if (mime === 'image/png' && !isDrawablePng(input.bytes))
		return err(
			domainError('validation', 'Unreadable or oversized PNG', {
				hint: 'Dieses PNG lässt sich nicht lesen oder hat mehr als 16 Millionen Bildpunkte.'
			})
		);
	const file = await ctx.files.put(scope, {
		kind: 'logo',
		bytes: input.bytes,
		mime,
		name: input.name ?? `logo.${mime === 'image/png' ? 'png' : 'jpg'}`
	});
	const previous = admin.value.logoFileId;
	const organisation = touch(ctx, { ...admin.value, logoFileId: file.id });
	await ctx.repos.organisations.update(organisation);
	if (previous) await ctx.files.delete(scope, previous);
	return ok({ organisation, file });
}

export async function removeOrganisationLogo(
	ctx: UseCaseContext,
	scope: Scope
): Promise<Result<Organisation>> {
	const admin = await requireAdmin(ctx, scope);
	if (!admin.ok) return admin;
	const previous = admin.value.logoFileId;
	if (!previous) return ok(admin.value);
	const organisation = touch(ctx, { ...admin.value, logoFileId: null });
	await ctx.repos.organisations.update(organisation);
	await ctx.files.delete(scope, previous);
	return ok(organisation);
}

async function loadExpense(
	ctx: UseCaseContext,
	scope: Scope,
	expenseId: Uuid
): Promise<Result<Expense>> {
	const expense = await ctx.repos.expenses.findById(scope, expenseId);
	if (!expense || expense.deletedAt !== null)
		return err(domainError('not_found', 'Expense not found', { expenseId }));
	return ok(expense);
}

export async function attachExpenseReceipt(
	ctx: UseCaseContext,
	scope: Scope,
	input: { expenseId: Uuid; bytes: Uint8Array; name?: string }
): Promise<Result<{ expense: Expense; file: StoredFile }>> {
	const loaded = await loadExpense(ctx, scope, input.expenseId);
	if (!loaded.ok) return loaded;
	const mime = detectMime(input.bytes);
	if (!mime) return err(domainError('validation', 'Belege sind PDF, PNG oder JPEG'));
	if (input.bytes.byteLength > MAX_RECEIPT_BYTES)
		return err(domainError('validation', 'Ein Beleg darf höchstens 10 MB gross sein'));
	const file = await ctx.files.put(scope, {
		kind: 'receipt',
		bytes: input.bytes,
		mime,
		name: input.name ?? 'beleg'
	});
	const previous = loaded.value.receiptFileId;
	const expense = touch(ctx, { ...loaded.value, receiptFileId: file.id });
	await ctx.repos.expenses.update(scope, expense);
	if (previous) await ctx.files.delete(scope, previous);
	return ok({ expense, file });
}

export async function removeExpenseReceipt(
	ctx: UseCaseContext,
	scope: Scope,
	input: { expenseId: Uuid }
): Promise<Result<Expense>> {
	const loaded = await loadExpense(ctx, scope, input.expenseId);
	if (!loaded.ok) return loaded;
	const previous = loaded.value.receiptFileId;
	if (!previous) return ok(loaded.value);
	const expense = touch(ctx, { ...loaded.value, receiptFileId: null });
	await ctx.repos.expenses.update(scope, expense);
	await ctx.files.delete(scope, previous);
	return ok(expense);
}

/** Bytes of a stored file for download routes; 404 when it is not this organisation's. */
export async function storedFileBytes(
	ctx: UseCaseContext,
	scope: Scope,
	fileId: Uuid
): Promise<Result<{ file: StoredFile; bytes: Uint8Array }>> {
	const stored = await ctx.files.get(scope, fileId);
	if (!stored) return err(domainError('not_found', 'File not found', { fileId }));
	return ok(stored);
}
