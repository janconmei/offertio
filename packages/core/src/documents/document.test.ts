import { describe, expect, it } from 'vitest';
import { rappen } from '../shared/money';
import {
	DocumentLineSchema,
	DocumentSchema,
	validateLines,
	type Document,
	type DocumentLine
} from './document';

const base = {
	id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
	organisationId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
	createdAt: '2026-01-01T00:00:00Z',
	updatedAt: '2026-01-01T00:00:00Z',
	deletedAt: null,
	pipelineId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e01',
	number: null,
	issueDate: '2026-03-01',
	language: 'de',
	currency: 'CHF',
	intro: null,
	notes: null,
	terms: null,
	discountPct: null,
	discountName: null,
	vatEnabled: true,
	subtotal: 10000,
	discountAmount: 0,
	vatTotal: 810,
	roundingAmount: 0,
	total: 10810,
	vatBreakdown: [{ rate: 8.1, base: 10000, amount: 810 }],
	sourceDocumentId: null,
	senderSnapshot: null,
	clientSnapshot: null,
	finalizedAt: null,
	sentAt: null,
	pdfFileId: null,
	createdBy: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e02'
};

const sender = {
	name: 'Studio',
	personName: null,
	senderNameFormat: 'company',
	qrCreditorFormat: 'company',
	street: 'Weg 1',
	postalCode: '8000',
	city: 'Zürich',
	country: 'CH',
	email: 'a@b.ch',
	phone: null,
	website: null,
	iban: 'CH4431999123000889012',
	vatNumber: null,
	logoFileId: null
};
const client = {
	name: 'K',
	street: null,
	postalCode: '3000',
	city: 'Bern',
	country: 'CH',
	email: null,
	vatNumber: null,
	contactName: null
};

const draftInvoice = {
	...base,
	type: 'invoice',
	status: 'draft',
	dueDate: '2026-03-31',
	paymentTermsDays: 30,
	qrReferenceType: null,
	qrReference: null
};
const finalizedInvoice = {
	...draftInvoice,
	status: 'sent',
	number: 'INV-2026-001',
	finalizedAt: '2026-03-01T10:00:00Z',
	sentAt: '2026-03-01T10:00:00Z',
	senderSnapshot: sender,
	clientSnapshot: client,
	qrReferenceType: 'QRR',
	qrReference: '000000000020260000000007' + '000'
};

function issuesOf(doc: unknown): string[] {
	const result = DocumentSchema.safeParse(doc);
	return result.success ? [] : result.error.issues.map((i) => i.path.join('.'));
}

describe('DocumentSchema invariants', () => {
	it('accepts a plain draft and a complete finalized invoice', () => {
		expect(issuesOf(draftInvoice)).toEqual([]);
		// make the QRR valid: recompute via a known valid reference
		const valid = { ...finalizedInvoice, qrReference: '210000000003139471430009017' };
		expect(issuesOf(valid)).toEqual([]);
	});

	it('ties number, status and snapshots to finalization', () => {
		expect(issuesOf({ ...draftInvoice, number: 'INV-2026-001' })).toContain('number');
		expect(issuesOf({ ...draftInvoice, status: 'sent' })).toContain('finalizedAt');
		expect(issuesOf({ ...draftInvoice, finalizedAt: '2026-03-01T10:00:00Z' })).toEqual(
			expect.arrayContaining([
				'status',
				'number',
				'senderSnapshot',
				'clientSnapshot',
				'qrReferenceType'
			])
		);
	});

	it('checks the payment reference against its type', () => {
		const valid = { ...finalizedInvoice, qrReference: '210000000003139471430009017' };
		expect(issuesOf({ ...valid, qrReference: 'AltesFormatOhnePruefziffer' })).toContain(
			'qrReference'
		);
		expect(issuesOf({ ...valid, qrReference: null })).toContain('qrReference');
		expect(
			issuesOf({ ...valid, qrReferenceType: 'SCOR', qrReference: 'RF18539007547034' })
		).toEqual([]);
		expect(
			issuesOf({ ...valid, qrReferenceType: 'SCOR', qrReference: 'RF19539007547034' })
		).toContain('qrReference');
		// NON keeps legacy values from the migration untouched.
		expect(
			issuesOf({ ...valid, qrReferenceType: 'NON', qrReference: 'AltesFormatOhnePruefziffer' })
		).toEqual([]);
	});

	it('still rejects unknown statuses per type', () => {
		expect(issuesOf({ ...draftInvoice, status: 'accepted' })).not.toEqual([]);
	});
});

describe('validateLines()', () => {
	const doc = DocumentSchema.parse(draftInvoice) as Document;
	const line = (overrides: Partial<DocumentLine>): DocumentLine =>
		DocumentLineSchema.parse({
			id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e10',
			organisationId: base.organisationId,
			createdAt: base.createdAt,
			updatedAt: base.updatedAt,
			documentId: doc.id,
			position: 1,
			name: 'Arbeit',
			description: null,
			quantity: 1,
			unit: 'hour',
			unitPrice: 10000,
			discountPct: null,
			vatRate: 8.1,
			lineTotal: 10000,
			catalogItemId: null,
			projectId: null,
			...overrides
		});

	it('accepts a well-formed priced line', () => {
		expect(validateLines(doc, [line({})]).ok).toBe(true);
	});

	it('rejects gaps in positions, missing prices and foreign lines', () => {
		expect(validateLines(doc, [line({ position: 2 })]).ok).toBe(false);
		expect(validateLines(doc, [line({ unitPrice: null })]).ok).toBe(false);
		expect(validateLines(doc, [line({ documentId: base.pipelineId as never })]).ok).toBe(false);
	});

	it('forces rate 0 without VAT and no prices on delivery notes', () => {
		expect(validateLines({ ...doc, vatEnabled: false }, [line({})]).ok).toBe(false);
		expect(validateLines({ ...doc, vatEnabled: false }, [line({ vatRate: 0 })]).ok).toBe(true);
		const dn = { id: doc.id, type: 'delivery_note' as const, vatEnabled: false };
		expect(validateLines(dn, [line({})]).ok).toBe(false);
		expect(
			validateLines(dn, [line({ unitPrice: null, vatRate: 0, lineTotal: rappen(0) })]).ok
		).toBe(true);
	});
});
