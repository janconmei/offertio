import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import { fixedClock } from '../ports/defaults';
import {
	seedOrganisation,
	testClientInput,
	testOrganisation,
	testPlainIbanOrganisation,
	testScope
} from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createClient } from '../use-cases/clients';
import { createPipeline } from '../use-cases/pipelines';
import { createDocument } from '../use-cases/documents/create-document';
import { finalizeDocument } from '../use-cases/documents/finalize-document';
import { recordPayment } from '../use-cases/documents/payments';
import { createReminder } from '../use-cases/documents/reminders';
import type { Invoice } from '../documents/document';
import { buildClientSnapshot, buildSenderSnapshot } from '../documents/snapshots';
import { buildQrBillData, resolveQrReference } from './qr-bill';
import { isValidQrReference } from '../swiss/qr-reference';
import { renderDocumentPdf, renderReceiptPdf, renderReminderPdf } from './index';

const scope = testScope();
const OUT_DIR = process.env['OFFERTIO_PDF_OUT'];

function save(name: string, bytes: Uint8Array): void {
	if (!OUT_DIR) return;
	mkdirSync(OUT_DIR, { recursive: true });
	writeFileSync(`${OUT_DIR}/${name}`, bytes);
}

/** Page count from the Pages tree (`/Count n`), the largest value wins. */
function pageCount(bytes: Uint8Array): number {
	const text = Buffer.from(bytes).toString('latin1');
	return Math.max(0, ...[...text.matchAll(/\/Count (\d+)/g)].map((m) => Number(m[1])));
}

async function setup(vatLiable = true) {
	const ctx = testContext({ clock: fixedClock('2026-03-01T10:00:00Z') });
	const organisation = testOrganisation(
		vatLiable
			? {
					vatLiable: true,
					vatNumber: 'CHE-123.456.789 MWST',
					vatMethod: 'effective',
					pdfSenderNameFormat: 'company_and_name'
				}
			: {}
	);
	seedOrganisation(ctx, organisation);
	const client = unwrap(
		await createClient(ctx, scope, testClientInput({ email: 'info@kunde.example' }))
	);
	const pipeline = unwrap(
		await createPipeline(ctx, scope, { clientId: client.id, title: 'Website Relaunch' })
	);
	return { ctx, organisation, client, pipeline };
}

const lines = [
	{
		name: 'Konzept und Beratung',
		description: 'Workshop, Sitemap, Wireframes',
		quantity: 12.5,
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
	},
	{
		name: 'Fotografie',
		quantity: 2,
		unit: 'day' as const,
		unitPrice: rappen(120000),
		discountPct: 10,
		vatRate: 8.1 as const
	}
];

describe('renderDocumentPdf()', () => {
	it('draws mixed formatting, soft breaks and nested lists', async () => {
		const { ctx, pipeline } = await setup();
		const text = (value: string, mark?: string) => ({
			type: 'text',
			text: value,
			...(mark ? { marks: [{ type: mark }] } : {})
		});
		const intro = JSON.stringify({
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [
						text('Bitte '),
						text('bis Freitag', 'bold'),
						{ type: 'hardBreak' },
						text('bestätigen', 'italic')
					]
				},
				{
					type: 'bulletList',
					content: [
						{
							type: 'listItem',
							content: [
								{ type: 'paragraph', content: [text('Aussen', 'bold')] },
								{
									type: 'orderedList',
									content: [
										{ type: 'listItem', content: [{ type: 'paragraph', content: [text('Innen')] }] }
									]
								}
							]
						}
					]
				}
			]
		});
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines, intro })
		);
		const offer = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		const bytes = unwrap(
			await renderDocumentPdf({
				document: offer,
				lines: created.lines,
				title: pipeline.title,
				sender: offer.senderSnapshot!,
				client: offer.clientSnapshot!,
				logo: null
			})
		);
		expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
	});

	it('renders a finalized invoice with QR-bill', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines,
				discountPct: 5,
				discountName: 'Treue',
				notes: 'Besten Dank für den Auftrag.'
			})
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		const bytes = unwrap(
			await renderDocumentPdf({
				document: invoice,
				lines: created.lines,
				title: pipeline.title,
				sender: invoice.senderSnapshot!,
				client: invoice.clientSnapshot!,
				logo: null
			})
		);
		save('invoice.pdf', bytes);
		expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
		// Content page plus the QR-bill page (not enough room below the totals).
		expect(pageCount(bytes)).toBe(2);
		// PDF streams are compressed, so the QR-bill shows up as size: cross, QR matrix and labels.
		const previewBytes = unwrap(
			await renderDocumentPdf({
				document: invoice,
				lines: created.lines,
				title: pipeline.title,
				sender: invoice.senderSnapshot!,
				client: invoice.clientSnapshot!,
				logo: null,
				preview: true
			})
		);
		expect(bytes.length).toBeGreaterThan(previewBytes.length + 4000);
	});

	it('renders a draft preview with placeholder instead of QR-bill, and refuses non-preview drafts', async () => {
		const { ctx, pipeline, organisation, client } = await setup(false);
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'invoice', lines })
		);
		const sender = buildSenderSnapshot(organisation, { firstName: 'Anna', lastName: 'Muster' });
		const snapshot = buildClientSnapshot(client, null);
		const refused = await renderDocumentPdf({
			document: created.document,
			lines: created.lines,
			title: pipeline.title,
			sender,
			client: snapshot,
			logo: null
		});
		expect(refused.ok).toBe(false);
		const bytes = unwrap(
			await renderDocumentPdf({
				document: created.document,
				lines: created.lines,
				title: pipeline.title,
				sender,
				client: snapshot,
				logo: null,
				preview: true
			})
		);
		save('invoice-preview.pdf', bytes);
		expect(bytes.length).toBeLessThan(8000);
	});

	it('renders offers with terms on a second page, delivery notes without prices and credit notes', async () => {
		const { ctx, pipeline } = await setup();
		const offer = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'offer',
				lines,
				intro: 'Vielen Dank für Ihre Anfrage.',
				terms: 'Zahlbar innert 30 Tagen.\nGerichtsstand ist Zürich.'
			})
		);
		const finalOffer = unwrap(
			await finalizeDocument(ctx, scope, { documentId: offer.document.id })
		);
		const offerBytes = unwrap(
			await renderDocumentPdf({
				document: finalOffer,
				lines: offer.lines,
				title: pipeline.title,
				sender: finalOffer.senderSnapshot!,
				client: finalOffer.clientSnapshot!,
				logo: null
			})
		);
		save('offer.pdf', offerBytes);
		expect(pageCount(offerBytes)).toBe(2);

		const dn = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'delivery_note',
				lines,
				sourceDocumentId: finalOffer.id
			})
		);
		const finalDn = unwrap(await finalizeDocument(ctx, scope, { documentId: dn.document.id }));
		const dnBytes = unwrap(
			await renderDocumentPdf({
				document: finalDn,
				lines: dn.lines,
				title: pipeline.title,
				sender: finalDn.senderSnapshot!,
				client: finalDn.clientSnapshot!,
				logo: null,
				related: { offerNumber: finalOffer.number }
			})
		);
		save('delivery-note.pdf', dnBytes);
		expect(pageCount(dnBytes)).toBe(1);

		const invoice = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'invoice', lines })
		);
		const finalInvoice = unwrap(
			await finalizeDocument(ctx, scope, { documentId: invoice.document.id })
		);
		const credit = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'credit_note',
				lines,
				correctsDocumentId: finalInvoice.id
			})
		);
		const finalCredit = unwrap(
			await finalizeDocument(ctx, scope, { documentId: credit.document.id })
		);
		const creditBytes = unwrap(
			await renderDocumentPdf({
				document: finalCredit,
				lines: credit.lines,
				title: pipeline.title,
				sender: finalCredit.senderSnapshot!,
				client: finalCredit.clientSnapshot!,
				logo: null,
				related: { invoiceNumber: finalInvoice.number }
			})
		);
		save('credit-note.pdf', creditBytes);
		expect(pageCount(creditBytes)).toBe(1);
	});

	it('breaks long line lists over several pages and keeps the QR-bill on the last', async () => {
		const { ctx, pipeline } = await setup();
		const many = Array.from({ length: 40 }, (_, i) => ({
			name: `Position ${i + 1}`,
			quantity: 1,
			unit: 'piece' as const,
			unitPrice: rappen(1000 + i)
		}));
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'invoice', lines: many })
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		const bytes = unwrap(
			await renderDocumentPdf({
				document: invoice,
				lines: created.lines,
				title: pipeline.title,
				sender: invoice.senderSnapshot!,
				client: invoice.clientSnapshot!,
				logo: null
			})
		);
		save('invoice-long.pdf', bytes);
		expect(pageCount(bytes)).toBeGreaterThanOrEqual(2);
	});

	it('fails cleanly when the sender lacks QR-bill data', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'invoice', lines })
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		const broken = { ...invoice.senderSnapshot!, iban: null };
		const result = await renderDocumentPdf({
			document: invoice,
			lines: created.lines,
			title: pipeline.title,
			sender: broken,
			client: invoice.clientSnapshot!,
			logo: null
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.details).toEqual({ problems: ['IBAN fehlt'] });
	});
});

describe('reminder and receipt PDFs', () => {
	it('renders a reminder with fee and a receipt for a payment', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines,
				paymentTermsDays: 0
			})
		);
		const invoice = unwrap(
			await finalizeDocument(ctx, scope, { documentId: created.document.id })
		) as Invoice;
		const payment = unwrap(
			await recordPayment(ctx, scope, {
				documentId: invoice.id,
				amount: rappen(50000),
				paidOn: isoDate('2026-03-01'),
				method: 'bank'
			})
		);
		const later = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids
		});
		const reminder = unwrap(await createReminder(later, scope, { documentId: invoice.id }));
		const second = unwrap(await createReminder(later, scope, { documentId: invoice.id }));

		const reminderBytes = unwrap(
			await renderReminderPdf({
				invoice: payment.invoice as Invoice,
				reminder: second,
				paid: rappen(50000),
				sender: invoice.senderSnapshot!,
				client: invoice.clientSnapshot!,
				logo: null
			})
		);
		save('reminder.pdf', reminderBytes);
		expect(reminderBytes.length).toBeGreaterThan(8000);
		expect(reminder.level).toBe(1);

		const receiptBytes = unwrap(
			await renderReceiptPdf({
				invoice,
				payment: payment.payment,
				paidTotal: rappen(50000),
				reminderFees: rappen(2000),
				receiptNumber: 'QUI-2026-001',
				issuedOn: isoDate('2026-03-21'),
				sender: invoice.senderSnapshot!,
				client: invoice.clientSnapshot!,
				logo: null
			})
		);
		save('receipt.pdf', receiptBytes);
		expect(pageCount(receiptBytes)).toBe(1);
	});
});

describe('robustness', () => {
	it('renders a reminder for a migrated NON invoice on a QR-IBAN sender', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines,
				paymentTermsDays: 0
			})
		);
		const invoice = unwrap(
			await finalizeDocument(ctx, scope, { documentId: created.document.id })
		) as Invoice;
		const migrated: Invoice = {
			...invoice,
			qrReferenceType: 'NON',
			qrReference: 'AltesFormatOhnePruefziffer'
		};
		const later = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids
		});
		const reminder = unwrap(await createReminder(later, scope, { documentId: invoice.id }));
		const result = await renderReminderPdf({
			invoice: migrated,
			reminder,
			paid: rappen(0),
			sender: invoice.senderSnapshot!,
			client: invoice.clientSnapshot!,
			logo: null
		});
		expect(result.ok).toBe(true);
	});

	it('ignores logo bytes that are not an image', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines })
		);
		const offer = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		const result = await renderDocumentPdf({
			document: offer,
			lines: created.lines,
			title: pipeline.title,
			sender: offer.senderSnapshot!,
			client: offer.clientSnapshot!,
			logo: new TextEncoder().encode('not an image')
		});
		expect(result.ok).toBe(true);
	});
});

describe('buildQrBillData()', () => {
	const sender = buildSenderSnapshot(
		testOrganisation({ pdfQrCreditorFormat: 'company_and_name' }),
		{ firstName: 'Anna', lastName: 'Muster' }
	);
	const client = {
		name: 'Kunde AG',
		street: 'Bahnhofstrasse 1',
		postalCode: '3000',
		city: 'Bern',
		country: 'CH',
		email: null,
		vatNumber: null,
		contactName: null
	};
	const invoice = {
		number: 'INV-2026-001',
		issueDate: isoDate('2026-03-01'),
		qrReferenceType: 'QRR' as const,
		qrReference: '210000000003139471430009017',
		currency: 'CHF' as const
	};

	it('maps snapshots and reference into swissqrbill data', () => {
		const data = unwrap(buildQrBillData(invoice, sender, client, rappen(123450)));
		expect(data).toMatchObject({
			amount: 1234.5,
			currency: 'CHF',
			reference: '210000000003139471430009017',
			message: 'Rechnung INV-2026-001',
			creditor: {
				name: 'Studio Muster, Anna Muster',
				account: sender.iban,
				zip: '8001',
				city: 'Zürich'
			},
			debtor: { name: 'Kunde AG', address: 'Bahnhofstrasse 1', zip: '3000' }
		});
	});

	it('omits the debtor without street and keeps NON on a plain IBAN', () => {
		const plain = buildSenderSnapshot(testPlainIbanOrganisation(), null);
		const data = unwrap(
			buildQrBillData(
				{ ...invoice, qrReferenceType: 'NON', qrReference: 'legacy' },
				plain,
				{ ...client, street: null },
				rappen(100)
			)
		);
		expect(data.debtor).toBeUndefined();
		expect(data.reference).toBeUndefined();
	});

	it('derives a QRR for migrated NON invoices on a QR-IBAN and drops QRR on a plain IBAN', () => {
		const migrated = {
			number: 'RE-2025-008',
			issueDate: isoDate('2025-06-10'),
			qrReferenceType: 'NON' as const,
			qrReference: 'AltesFormatOhnePruefziffer'
		};
		const resolved = unwrap(resolveQrReference(migrated, sender.iban!));
		expect(resolved.type).toBe('QRR');
		expect(resolved.derived).toBe(true);
		expect(isValidQrReference(resolved.reference ?? '')).toBe(true);
		// 26-digit body = issue year + zero-padded digits of the number, then the check digit
		expect(resolved.reference?.slice(2, 6)).toBe('2025');
		expect(resolved.reference?.slice(6, 26)).toBe('00000000000002025008');

		const plain = testPlainIbanOrganisation().iban!;
		expect(unwrap(resolveQrReference({ ...invoice, qrReferenceType: 'QRR' }, plain))).toEqual({
			type: 'NON',
			reference: null,
			derived: true
		});
		expect(
			unwrap(
				resolveQrReference(
					{ ...invoice, qrReferenceType: 'SCOR', qrReference: 'RF18539007547034' },
					plain
				)
			).type
		).toBe('SCOR');
		expect(resolveQrReference({ ...migrated, number: 'ohne-ziffern' }, sender.iban!).ok).toBe(
			false
		);
	});

	it('reports missing sender data in German', () => {
		const result = buildQrBillData(
			invoice,
			{ ...sender, street: '', iban: 'CH00' },
			client,
			rappen(100)
		);
		expect(result.ok).toBe(false);
		if (!result.ok)
			expect(result.error.details).toEqual({ problems: ['Strasse fehlt', 'IBAN ungültig'] });
	});
});
