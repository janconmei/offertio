import { toIsoDateTime } from '../../shared/dates';
import { domainError, err, ok, type Result } from '../../shared/result';
import { dueDateFor } from '../../documents/defaults';
import type { Document } from '../../documents/document';
import type { Scope, UseCaseContext } from '../../ports';
import { loadDocument, requireDraft, touch, verifyLineReferences } from '../shared';
import { buildLines, linesToInput } from './build-lines';
import type { DocumentWithLines } from './create-document';
import type { UpdateDraftDocumentInput } from './inputs';

/** Edits a draft: text fields, dates, discount and lines. Totals are recomputed. */
export async function updateDraftDocument(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateDraftDocumentInput
): Promise<Result<DocumentWithLines>> {
	const loaded = await loadDocument(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	const draft = requireDraft(loaded.value);
	if (!draft.ok) return draft;
	const current = draft.value;

	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));

	if (input.lines) {
		const references = await verifyLineReferences(ctx, scope, input.lines);
		if (!references.ok) return references;
	}
	const existingLines = await ctx.repos.documentLines.listByDocument(scope, current.id);
	const lineInput = input.lines ?? linesToInput(existingLines);
	const discountPct = input.discountPct === undefined ? current.discountPct : input.discountPct;
	const issueDate = input.issueDate ?? current.issueDate;

	const built = buildLines(lineInput, {
		ids: ctx.ids,
		now: toIsoDateTime(ctx.clock.now()),
		organisationId: scope.organisationId,
		documentId: current.id,
		type: current.type,
		organisation,
		vatEnabled: current.vatEnabled,
		discountPct,
		existing: existingLines
	});

	const base = {
		...current,
		issueDate,
		intro: input.intro === undefined ? current.intro : input.intro,
		notes: input.notes === undefined ? current.notes : input.notes,
		terms: input.terms === undefined ? current.terms : input.terms,
		discountPct: current.type === 'delivery_note' ? null : discountPct,
		discountName:
			current.type === 'delivery_note'
				? null
				: input.discountName === undefined
					? current.discountName
					: input.discountName,
		subtotal: built.totals.subtotal,
		discountAmount: built.totals.discountAmount,
		vatTotal: built.totals.vatTotal,
		roundingAmount: built.totals.roundingAmount,
		total: built.totals.total,
		vatBreakdown: built.totals.vatBreakdown
	};

	let updated: Document;
	switch (base.type) {
		case 'offer':
			updated = { ...base, validUntil: input.validUntil ?? base.validUntil };
			break;
		case 'invoice': {
			const paymentTermsDays = input.paymentTermsDays ?? base.paymentTermsDays;
			updated = { ...base, paymentTermsDays, dueDate: dueDateFor(issueDate, paymentTermsDays) };
			break;
		}
		case 'delivery_note':
			updated = {
				...base,
				deliveryDate: input.deliveryDate ?? base.deliveryDate,
				deliveryAddress:
					input.deliveryAddress === undefined ? base.deliveryAddress : input.deliveryAddress
			};
			break;
		case 'credit_note':
			updated = base;
			break;
	}

	const stamped = touch(ctx, updated);
	await ctx.repos.documents.update(scope, stamped);
	await ctx.repos.documentLines.replaceForDocument(scope, current.id, built.lines);
	return ok({ document: stamped, lines: built.lines });
}
