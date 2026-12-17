import { beforeEach, describe, expect, it } from 'vitest';
import { isoDate } from '../../shared/dates';
import { rappen } from '../../shared/money';
import { unwrap } from '../../shared/result';
import { isValidQrReference, isValidScorReference } from '../../swiss/qr-reference';
import { fixedClock } from '../../ports/defaults';
import {
	seedOrganisation,
	testClientInput,
	testOrganisation,
	testPlainIbanOrganisation,
	testScope
} from '../../testing/fixtures';
import { testContext } from '../../testing/in-memory';
import { createClient } from '../clients';
import { createPipeline } from '../pipelines';
import { createProject, createTimeEntry } from '../time';
import { addTimeEntriesToDraft } from './bill-time';
import { createDocument } from './create-document';
import { createCreditNote, createDocumentFromOffer, deriveDocument } from './derive-documents';
import { finalizeDocument } from './finalize-document';
import { acceptOffer, cancelDocument, expireOffers, rejectOffer } from './lifecycle';
import { deletePayment, recordPayment } from './payments';
import { createReminder } from './reminders';
import { updateDraftDocument } from './update-draft-document';

const scope = testScope();

async function setup(organisation = testOrganisation()) {
	const ctx = testContext({ clock: fixedClock('2026-03-01T10:00:00Z') });
	seedOrganisation(ctx, organisation);
	const client = unwrap(await createClient(ctx, scope, testClientInput()));
	const pipeline = unwrap(
		await createPipeline(ctx, scope, { clientId: client.id, title: 'Website Relaunch' })
	);
	return { ctx, client, pipeline };
}

const twoLines = [
	{
		name: 'Konzept',
		quantity: 10,
		unit: 'hour' as const,
		unitPrice: rappen(15000),
		vatRate: 8.1 as const
	},
	{
		name: 'Hosting',
		quantity: 1,
		unit: 'flat' as const,
		unitPrice: rappen(9900),
		vatRate: 2.6 as const
	}
];

describe('createDocument()', () => {
	it('creates an invoice draft with computed totals, due date and no number', async () => {
		const { ctx, pipeline } = await setup();
		const { document, lines } = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		expect(document.type).toBe('invoice');
		expect(document.status).toBe('draft');
		expect(document.number).toBeNull();
		expect(document.issueDate).toBe('2026-03-01');
		if (document.type === 'invoice') {
			expect(document.paymentTermsDays).toBe(30);
			expect(document.dueDate).toBe('2026-03-31');
		}
		// The default organisation is not VAT liable: rates are forced to 0, no breakdown.
		expect(document.vatEnabled).toBe(false);
		expect(lines.map((l) => l.vatRate)).toEqual([0, 0]);
		expect(document.subtotal).toBe(159900);
		expect(document.vatTotal).toBe(0);
		expect(document.total).toBe(159900);
		expect(lines.map((l) => l.position)).toEqual([1, 2]);
	});

	it('snapshots VAT liability and applies client defaults', async () => {
		const { ctx } = await setup(
			testOrganisation({
				vatLiable: true,
				vatNumber: 'CHE-123.456.789 MWST',
				vatMethod: 'effective',
				vatAccountingBasis: 'agreed'
			})
		);
		const client = unwrap(
			await createClient(
				ctx,
				scope,
				testClientInput({
					defaultPaymentTermsDays: 10,
					defaultDiscountPct: 5,
					defaultDiscountName: 'Treuerabatt'
				})
			)
		);
		const pipeline = unwrap(
			await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' })
		);
		const { document } = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		expect(document.vatEnabled).toBe(true);
		expect(document.discountPct).toBe(5);
		expect(document.discountName).toBe('Treuerabatt');
		expect(document.vatBreakdown).toEqual([
			{ rate: 8.1, base: 142500, amount: 11543 },
			{ rate: 2.6, base: 9405, amount: 245 }
		]);
		// 159900 - 7995 + 11788 = 163693 -> 163695
		expect(document.total).toBe(163695);
		expect(document.roundingAmount).toBe(2);
		if (document.type === 'invoice') expect(document.dueDate).toBe('2026-03-11');
	});

	it('builds offers with a 30 day validity and delivery notes without prices', async () => {
		const { ctx, pipeline } = await setup();
		const offer = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		).document;
		if (offer.type === 'offer') expect(offer.validUntil).toBe('2026-03-31');

		const dn = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'delivery_note',
				lines: twoLines
			})
		);
		expect(dn.document.total).toBe(0);
		expect(dn.lines.every((l) => l.unitPrice === null && l.lineTotal === 0)).toBe(true);
	});

	it('rejects credit notes without a finalized invoice', async () => {
		const { ctx, pipeline } = await setup();
		const missing = await createDocument(ctx, scope, {
			pipelineId: pipeline.id,
			type: 'credit_note',
			lines: twoLines
		});
		expect(missing.ok).toBe(false);
		const draftInvoice = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		).document;
		const notFinal = await createDocument(ctx, scope, {
			pipelineId: pipeline.id,
			type: 'credit_note',
			lines: twoLines,
			correctsDocumentId: draftInvoice.id
		});
		expect(notFinal.ok).toBe(false);
		if (!notFinal.ok) expect(notFinal.error.code).toBe('precondition_failed');
	});

	it('fails for unknown pipelines', async () => {
		const { ctx } = await setup();
		const result = await createDocument(ctx, scope, {
			pipelineId: '00000000-0000-7000-8000-00000000ffff' as never,
			type: 'offer',
			lines: []
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('not_found');
	});
});

describe('updateDraftDocument()', () => {
	it('replaces lines, recomputes totals and moves the due date with the terms', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		const updated = unwrap(
			await updateDraftDocument(ctx, scope, {
				documentId: created.document.id,
				lines: [{ name: 'Nur Konzept', quantity: 2, unit: 'hour', unitPrice: rappen(10000) }],
				paymentTermsDays: 10,
				discountPct: 50
			})
		);
		expect(updated.lines).toHaveLength(1);
		expect(updated.document.subtotal).toBe(20000);
		expect(updated.document.discountAmount).toBe(10000);
		expect(updated.document.total).toBe(10000);
		if (updated.document.type === 'invoice') expect(updated.document.dueDate).toBe('2026-03-11');
		expect(await ctx.repos.documentLines.listByDocument(scope, created.document.id)).toHaveLength(
			1
		);
	});

	it('keeps existing lines when none are sent', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		const updated = unwrap(
			await updateDraftDocument(ctx, scope, { documentId: created.document.id, notes: 'Danke' })
		);
		expect(updated.document.notes).toBe('Danke');
		expect(updated.document.total).toBe(created.document.total);
		expect(updated.lines).toHaveLength(2);
	});

	it('refuses to touch finalized documents', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		const result = await updateDraftDocument(ctx, scope, {
			documentId: created.document.id,
			notes: 'x'
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('immutable');
	});
});

describe('finalizeDocument()', () => {
	it('allocates the number, snapshots sender and client and moves to sent', async () => {
		const { ctx, pipeline, client } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		const finalized = unwrap(
			await finalizeDocument(ctx, scope, { documentId: created.document.id })
		);
		expect(finalized.number).toBe('INV-2026-001');
		expect(finalized.status).toBe('sent');
		expect(finalized.finalizedAt).toBe('2026-03-01T10:00:00.000Z');
		expect(finalized.sentAt).toBe('2026-03-01T10:00:00.000Z');
		expect(finalized.senderSnapshot).toMatchObject({
			name: 'Studio Muster',
			iban: testOrganisation().iban
		});
		expect(finalized.clientSnapshot).toMatchObject({
			name: client.name,
			city: 'Bern',
			contactName: null
		});
		if (finalized.type === 'invoice') {
			expect(finalized.qrReferenceType).toBe('QRR');
			expect(isValidQrReference(finalized.qrReference ?? '')).toBe(true);
		}
		const second = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		expect(
			unwrap(await finalizeDocument(ctx, scope, { documentId: second.document.id })).number
		).toBe('INV-2026-002');
		expect(ctx.repos.activityRows.map((a) => a.content)).toContain(
			'Rechnung INV-2026-001 erstellt'
		);
		expect((await ctx.repos.pipelines.findById(scope, pipeline.id))?.status).toBe('in_progress');
	});

	it('uses SCOR references for plain IBANs and refuses invoices without IBAN', async () => {
		const plain = await setup(testPlainIbanOrganisation());
		const created = unwrap(
			await createDocument(plain.ctx, scope, {
				pipelineId: plain.pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		const finalized = unwrap(
			await finalizeDocument(plain.ctx, scope, { documentId: created.document.id })
		);
		if (finalized.type === 'invoice') {
			expect(finalized.qrReferenceType).toBe('SCOR');
			expect(isValidScorReference(finalized.qrReference ?? '')).toBe(true);
		}

		const none = await setup(testOrganisation({ iban: null, ibanKind: null }));
		const draft = unwrap(
			await createDocument(none.ctx, scope, {
				pipelineId: none.pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		const result = await finalizeDocument(none.ctx, scope, { documentId: draft.document.id });
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('precondition_failed');
		// Offers do not need an IBAN.
		const offer = unwrap(
			await createDocument(none.ctx, scope, {
				pipelineId: none.pipeline.id,
				type: 'offer',
				lines: twoLines
			})
		);
		expect(
			unwrap(await finalizeDocument(none.ctx, scope, { documentId: offer.document.id })).number
		).toBe('OFF-2026-001');
	});

	it('needs at least one line and runs only once', async () => {
		const { ctx, pipeline } = await setup();
		const empty = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: [] })
		);
		const result = await finalizeDocument(ctx, scope, { documentId: empty.document.id });
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('precondition_failed');

		const dn = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'delivery_note',
				lines: twoLines
			})
		);
		const delivered = unwrap(await finalizeDocument(ctx, scope, { documentId: dn.document.id }));
		expect(delivered.status).toBe('delivered');
		expect(delivered.number).toBe('DN-2026-001');
		const again = await finalizeDocument(ctx, scope, { documentId: dn.document.id });
		expect(again.ok).toBe(false);
		if (!again.ok) expect(again.error.code).toBe('immutable');
	});
});

describe('payments', () => {
	async function sentInvoice() {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		return { ctx, pipeline, invoice };
	}

	it('moves sent -> partially_paid -> paid as payments arrive, and back when one is removed', async () => {
		const { ctx, pipeline, invoice } = await sentInvoice();
		const first = unwrap(
			await recordPayment(ctx, scope, {
				documentId: invoice.id,
				amount: rappen(59900),
				paidOn: isoDate('2026-03-05'),
				method: 'bank'
			})
		);
		expect(first.invoice.status).toBe('partially_paid');

		const second = unwrap(
			await recordPayment(ctx, scope, {
				documentId: invoice.id,
				amount: rappen(100000),
				paidOn: isoDate('2026-03-06')
			})
		);
		expect(second.invoice.status).toBe('paid');
		expect((await ctx.repos.pipelines.findById(scope, pipeline.id))?.status).toBe('completed');

		const afterDelete = unwrap(await deletePayment(ctx, scope, { paymentId: second.payment.id }));
		expect(afterDelete.status).toBe('partially_paid');
		const afterSecondDelete = unwrap(
			await deletePayment(ctx, scope, { paymentId: first.payment.id })
		);
		expect(afterSecondDelete.status).toBe('sent');
		expect(ctx.repos.activityRows.some((a) => a.content.includes('Zahlung von CHF 599.00'))).toBe(
			true
		);
	});

	it('rejects payments on drafts, offers and cancelled invoices', async () => {
		const { ctx, pipeline } = await setup();
		const draft = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		const onDraft = await recordPayment(ctx, scope, {
			documentId: draft.document.id,
			amount: rappen(100),
			paidOn: isoDate('2026-03-05')
		});
		expect(onDraft.ok).toBe(false);

		const offer = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		const onOffer = await recordPayment(ctx, scope, {
			documentId: offer.document.id,
			amount: rappen(100),
			paidOn: isoDate('2026-03-05')
		});
		expect(onOffer.ok).toBe(false);
		if (!onOffer.ok) expect(onOffer.error.code).toBe('validation');

		unwrap(await cancelDocument(ctx, scope, { documentId: draft.document.id }));
		const onCancelled = await recordPayment(ctx, scope, {
			documentId: draft.document.id,
			amount: rappen(100),
			paidOn: isoDate('2026-03-05')
		});
		expect(onCancelled.ok).toBe(false);
	});
});

describe('reminders', () => {
	it('requires an overdue, unpaid invoice and issues levels in order with defaults', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines,
				paymentTermsDays: 10
			})
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));

		const tooEarly = await createReminder(ctx, scope, { documentId: invoice.id });
		expect(tooEarly.ok).toBe(false);

		const later = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids
		});
		const first = unwrap(await createReminder(later, scope, { documentId: invoice.id }));
		expect(first.level).toBe(1);
		expect(first.fee).toBe(0);
		expect(first.issuedOn).toBe('2026-03-20');
		expect(first.dueOn).toBe('2026-03-30');
		expect(first.text).toContain('höflich daran zu erinnern');

		const second = unwrap(
			await createReminder(later, scope, { documentId: invoice.id, fee: rappen(1500) })
		);
		expect(second.level).toBe(2);
		expect(second.fee).toBe(1500);
		const third = unwrap(await createReminder(later, scope, { documentId: invoice.id }));
		expect(third.fee).toBe(4000);
		const fourth = await createReminder(later, scope, { documentId: invoice.id });
		expect(fourth.ok).toBe(false);
	});

	it('fills the placeholders of the reminder text', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines,
				paymentTermsDays: 10
			})
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		const later = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids
		});
		const reminder = unwrap(
			await createReminder(later, scope, {
				documentId: invoice.id,
				text: 'Rechnung {{document.number}} ist offen.'
			})
		);
		expect(reminder.text).toBe(`Rechnung ${invoice.number} ist offen.`);
	});

	it('refuses reminders once the invoice is paid', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines,
				paymentTermsDays: 0
			})
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		unwrap(
			await recordPayment(ctx, scope, {
				documentId: invoice.id,
				amount: invoice.total,
				paidOn: isoDate('2026-03-01')
			})
		);
		const later = testContext({
			clock: fixedClock('2026-04-01T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids
		});
		const result = await createReminder(later, scope, { documentId: invoice.id });
		expect(result.ok).toBe(false);
	});
});

describe('offer lifecycle', () => {
	it('accepts or rejects sent offers only', async () => {
		const { ctx, pipeline } = await setup();
		const draft = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		expect((await acceptOffer(ctx, scope, { documentId: draft.document.id })).ok).toBe(false);

		const sent = unwrap(await finalizeDocument(ctx, scope, { documentId: draft.document.id }));
		const accepted = unwrap(await acceptOffer(ctx, scope, { documentId: sent.id }));
		expect(accepted.status).toBe('accepted');
		expect(accepted.acceptedAt).toBe('2026-03-01T10:00:00.000Z');
		expect((await rejectOffer(ctx, scope, { documentId: sent.id })).ok).toBe(false);
		expect((await ctx.repos.pipelines.findById(scope, pipeline.id))?.status).toBe('completed');
	});

	it('expires sent offers past their validity in a sweep', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		expect(unwrap(await expireOffers(ctx, scope))).toHaveLength(0);

		const later = testContext({
			clock: fixedClock('2026-04-15T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids
		});
		const expired = unwrap(await expireOffers(later, scope));
		expect(expired.map((o) => o.status)).toEqual(['expired']);
		expect((await later.repos.pipelines.findById(scope, pipeline.id))?.status).toBe(
			'needs_attention'
		);
		expect(unwrap(await expireOffers(later, scope))).toHaveLength(0);
	});

	it('accepts an expired offer late and completes the pipeline', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		const later = testContext({
			clock: fixedClock('2026-04-15T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids
		});
		const [expired] = unwrap(await expireOffers(later, scope));
		const accepted = unwrap(await acceptOffer(later, scope, { documentId: expired!.id }));
		expect(accepted.status).toBe('accepted');
		expect(accepted.acceptedAt).toBe('2026-04-15T09:00:00.000Z');
		expect((await later.repos.pipelines.findById(scope, pipeline.id))?.status).toBe('completed');
		expect(unwrap(await expireOffers(later, scope))).toHaveLength(0);
	});

	it('prefills intro and terms of new documents from the text templates', async () => {
		const { ctx, pipeline } = await setup();
		const base = {
			organisationId: scope.organisationId,
			createdAt: '2026-03-01T10:00:00.000Z',
			updatedAt: '2026-03-01T10:00:00.000Z',
			deletedAt: null,
			language: 'de',
			name: null
		};
		await ctx.repos.textTemplates.save(scope, {
			...base,
			id: ctx.ids.next(),
			kind: 'intro',
			body: 'Guten Tag'
		} as never);
		await ctx.repos.textTemplates.save(scope, {
			...base,
			id: ctx.ids.next(),
			kind: 'terms',
			body: 'Zahlbar in 30 Tagen'
		} as never);

		const plain = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		expect(plain.document.intro).toBe('Guten Tag');
		expect(plain.document.terms).toBe('Zahlbar in 30 Tagen');

		const own = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines,
				intro: 'Eigener Text',
				terms: null
			})
		);
		expect(own.document.intro).toBe('Eigener Text');
		expect(own.document.terms).toBeNull();
	});

	it('keeps the formatting of the texts when deriving from an offer', async () => {
		const { ctx, pipeline } = await setup();
		const intro = JSON.stringify({
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [{ type: 'text', text: 'Guten Tag', marks: [{ type: 'bold' }] }]
				},
				{
					type: 'bulletList',
					content: [
						{
							type: 'listItem',
							content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Punkt' }] }]
						}
					]
				}
			]
		});
		const offer = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'offer',
				lines: twoLines,
				intro
			})
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: offer.document.id }));
		const derived = unwrap(
			await createDocumentFromOffer(ctx, scope, { offerId: offer.document.id, type: 'invoice' })
		);
		expect(derived.document.intro).toBe(intro);
	});

	it('does not add the client discount to a copy of a document without one', async () => {
		const { ctx, pipeline, client } = await setup();
		const offer = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'offer',
				lines: twoLines,
				discountPct: null
			})
		);
		const stored = await ctx.repos.clients.findById(scope, client.id);
		await ctx.repos.clients.update(scope, {
			...stored!,
			defaultDiscountPct: 10,
			defaultDiscountName: 'Treue'
		});
		const copy = unwrap(
			await deriveDocument(ctx, scope, { sourceId: offer.document.id, type: 'invoice' })
		);
		expect(copy.document.discountPct).toBeNull();
		expect(copy.document.discountName).toBeNull();
		expect(copy.document.total).toBe(offer.document.total);
	});

	it('does not prefill documents derived from another document', async () => {
		const { ctx, pipeline } = await setup();
		const offer = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: offer.document.id }));
		await ctx.repos.textTemplates.save(scope, {
			organisationId: scope.organisationId,
			createdAt: '2026-03-01T10:00:00.000Z',
			updatedAt: '2026-03-01T10:00:00.000Z',
			deletedAt: null,
			language: 'de',
			name: null,
			id: ctx.ids.next(),
			kind: 'intro',
			body: 'Guten Tag'
		} as never);
		const derived = unwrap(
			await createDocumentFromOffer(ctx, scope, { offerId: offer.document.id, type: 'invoice' })
		);
		expect(derived.document.intro).toBeNull();
	});

	it('cancels drafts and sent offers, never sent invoices', async () => {
		const { ctx, pipeline } = await setup();
		const offer = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: offer.document.id }));
		expect(unwrap(await cancelDocument(ctx, scope, { documentId: offer.document.id })).status).toBe(
			'cancelled'
		);

		const invoice = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: invoice.document.id }));
		const result = await cancelDocument(ctx, scope, { documentId: invoice.document.id });
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('invalid_transition');
	});
});

describe('derived documents', () => {
	it('copies lines from a finalized offer into an invoice and a delivery note', async () => {
		const { ctx, pipeline } = await setup();
		const offer = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'offer',
				lines: twoLines,
				discountPct: 10,
				notes: 'N'
			})
		);
		expect(
			(
				await createDocumentFromOffer(ctx, scope, {
					offerId: offer.document.id,
					type: 'delivery_note'
				})
			).ok
		).toBe(false);
		unwrap(await finalizeDocument(ctx, scope, { documentId: offer.document.id }));

		const invoice = unwrap(
			await createDocumentFromOffer(ctx, scope, { offerId: offer.document.id, type: 'invoice' })
		);
		expect(invoice.document.sourceDocumentId).toBe(offer.document.id);
		expect(invoice.document.total).toBe(offer.document.total);
		expect(invoice.document.notes).toBe('N');
		expect(invoice.lines.map((l) => [l.name, l.unitPrice])).toEqual(
			twoLines.map((l) => [l.name, l.unitPrice])
		);

		const dn = unwrap(
			await createDocumentFromOffer(ctx, scope, {
				offerId: offer.document.id,
				type: 'delivery_note'
			})
		);
		expect(dn.lines.every((l) => l.unitPrice === null)).toBe(true);
	});

	it('copies a draft offer into an invoice without calling it the source', async () => {
		const { ctx, pipeline } = await setup();
		const offer = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		const invoice = unwrap(
			await deriveDocument(ctx, scope, { sourceId: offer.document.id, type: 'invoice' })
		);
		expect(invoice.document.type).toBe('invoice');
		expect(invoice.document.pipelineId).toBe(pipeline.id);
		expect(invoice.document.sourceDocumentId).toBeNull();
		expect(invoice.lines.map((l) => l.name)).toEqual(twoLines.map((l) => l.name));
	});

	describe('a draft offer with billed time', () => {
		async function offerWithTime() {
			const { ctx, pipeline } = await setup();
			const offer = unwrap(
				await createDocument(ctx, scope, {
					pipelineId: pipeline.id,
					type: 'offer',
					lines: twoLines
				})
			);
			const project = unwrap(
				await createProject(ctx, scope, { name: 'Projekt', hourlyRate: rappen(15000) })
			);
			const entry = unwrap(
				await createTimeEntry(ctx, scope, {
					projectId: project.id,
					date: isoDate('2026-03-01'),
					durationMinutes: 60
				})
			);
			unwrap(
				await addTimeEntriesToDraft(ctx, scope, {
					documentId: offer.document.id,
					entryIds: [entry.id],
					grouping: 'single'
				})
			);
			return { ctx, pipeline, offer };
		}

		it('is refused as a source, the time could be billed twice', async () => {
			const { ctx, pipeline, offer } = await offerWithTime();
			const result = await deriveDocument(ctx, scope, {
				sourceId: offer.document.id,
				type: 'invoice'
			});
			expect(result).toMatchObject({
				ok: false,
				error: {
					code: 'precondition_failed',
					details: { hint: expect.stringContaining('Finalisiere die Offerte') }
				}
			});
			expect(await ctx.repos.documents.listByPipeline(scope, pipeline.id)).toHaveLength(1);
		});

		it('becomes a source once it is finalized', async () => {
			const { ctx, offer } = await offerWithTime();
			unwrap(await finalizeDocument(ctx, scope, { documentId: offer.document.id }));
			const invoice = unwrap(
				await deriveDocument(ctx, scope, { sourceId: offer.document.id, type: 'invoice' })
			);
			expect(invoice.document.sourceDocumentId).toBe(offer.document.id);
		});
	});

	it('creates an offer from an invoice with the same lines and texts', async () => {
		const { ctx, pipeline } = await setup();
		const invoice = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines,
				intro: 'Hallo',
				terms: null,
				discountPct: 5
			})
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: invoice.document.id }));
		const offer = unwrap(
			await deriveDocument(ctx, scope, { sourceId: invoice.document.id, type: 'offer' })
		);
		expect(offer.document.type).toBe('offer');
		expect(offer.document.status).toBe('draft');
		expect(offer.document.number).toBeNull();
		expect(offer.document.sourceDocumentId).toBeNull();
		expect(offer.document.intro).toBe('Hallo');
		expect(offer.document.discountPct).toBe(5);
		expect(offer.lines.map((l) => [l.name, l.unitPrice])).toEqual(
			twoLines.map((l) => [l.name, l.unitPrice])
		);
	});

	it('still derives from a finalized offer and names it the source', async () => {
		const { ctx, pipeline } = await setup();
		const offer = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: offer.document.id }));
		const invoice = unwrap(
			await deriveDocument(ctx, scope, { sourceId: offer.document.id, type: 'invoice' })
		);
		expect(invoice.document.sourceDocumentId).toBe(offer.document.id);
	});

	it('refuses combinations that make no sense', async () => {
		const { ctx, pipeline } = await setup();
		const offer = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		const invoice = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		for (const input of [
			{ sourceId: offer.document.id, type: 'offer' as const },
			{ sourceId: invoice.document.id, type: 'invoice' as const },
			{ sourceId: invoice.document.id, type: 'delivery_note' as const }
		]) {
			expect(await deriveDocument(ctx, scope, input)).toMatchObject({
				ok: false,
				error: { code: 'validation' }
			});
		}
	});

	it('creates a credit note that mirrors a finalized invoice', async () => {
		const { ctx, pipeline } = await setup();
		const invoice = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: twoLines
			})
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: invoice.document.id }));
		const credit = unwrap(await createCreditNote(ctx, scope, { invoiceId: invoice.document.id }));
		expect(credit.document.type).toBe('credit_note');
		if (credit.document.type === 'credit_note')
			expect(credit.document.correctsDocumentId).toBe(invoice.document.id);
		expect(credit.document.total).toBe(invoice.document.total);
		const issued = unwrap(await finalizeDocument(ctx, scope, { documentId: credit.document.id }));
		expect(issued.number).toBe('CN-2026-001');
		expect(issued.status).toBe('issued');
	});
});

describe('scope isolation', () => {
	beforeEach(() => undefined);

	it('never returns another organisation’s document', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: twoLines })
		);
		const foreign = {
			organisationId: '00000000-0000-7000-8000-0000000000ff' as never,
			memberId: scope.memberId
		};
		const result = await finalizeDocument(ctx, foreign, { documentId: created.document.id });
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('not_found');
	});
});
