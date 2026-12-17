import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { testMember, testOrganisation } from '../testing/fixtures';
import {
	DEFAULT_NUMBER_PREFIXES,
	NUMBER_PATTERN_DEFAULT,
	type NumberSequence
} from '../entities/numbering';
import { renderDocumentPdf } from '../pdf';
import { unwrap } from '../shared/result';
import { buildSampleDocument } from './sample-document';

const today = isoDate('2026-11-10');
const sequence = {
	id: '00000000-0000-7000-8000-0000000000d1',
	organisationId: '00000000-0000-7000-8000-0000000000a1',
	createdAt: '2026-01-01T00:00:00Z',
	updatedAt: '2026-01-01T00:00:00Z',
	documentType: 'invoice',
	prefix: DEFAULT_NUMBER_PREFIXES.invoice,
	pattern: NUMBER_PATTERN_DEFAULT,
	year: null,
	nextValue: 5
} as NumberSequence;
const member = testMember();
const build = (overrides: Parameters<typeof testOrganisation>[0] = {}) =>
	buildSampleDocument({
		organisation: testOrganisation(overrides),
		member,
		sequence,
		templates: [],
		today
	});

describe('buildSampleDocument', () => {
	it('prints the next invoice number without using it up', () => {
		const sample = build();
		expect(sample.document.number).toBe('INV-2026-005');
		expect(sequence.nextValue).toBe(5);
	});

	it('shows missing sender fields as gaps in the document, not as errors', () => {
		const sample = build({
			name: 'neu@example.ch',
			email: 'neu@example.ch',
			street: '',
			postalCode: '',
			city: ''
		});
		expect(sample.sender).toMatchObject({
			name: '[Firmenname]',
			street: '[Strasse und Nr.]',
			postalCode: '[PLZ]',
			city: '[Ort]'
		});
	});

	it('uses the payment part only when the data would produce a valid QR-bill', () => {
		expect(build().samplePaymentPart).toBe(true);
		expect(build({ iban: null, ibanKind: null }).samplePaymentPart).toBe(false);
		expect(build({ street: '' }).samplePaymentPart).toBe(false);
	});

	it('explains what the payment part still needs', () => {
		expect(build({ iban: null, ibanKind: null }).paymentPartGap).toContain('IBAN');
	});

	it('follows VAT, payment terms and rounding of the organisation', () => {
		const withVat = build({
			vatLiable: true,
			vatNumber: 'CHE-123.456.789 MWST',
			vatMethod: 'effective',
			defaultPaymentTermsDays: 10
		});
		expect(withVat.document).toMatchObject({ vatEnabled: true, paymentTermsDays: 10 });
		expect(withVat.document.dueDate).toBe('2026-11-20');
		expect(withVat.document.total % 5).toBe(0);
		expect(withVat.document.roundingAmount).not.toBe(0);
		const without = build({ vatLiable: false });
		expect(without.document.vatTotal).toBe(0);
	});

	it('carries the QR reference that fits the IBAN kind', () => {
		expect(build().document.qrReferenceType).toBe('QRR');
		expect(
			build({ iban: 'CH9300762011623852957', ibanKind: 'iban' }).document.qrReferenceType
		).toBe('SCOR');
	});

	it('prints the texts that are saved, and nothing when none are', () => {
		const saved = buildSampleDocument({
			organisation: testOrganisation(),
			member,
			sequence,
			templates: [
				{ kind: 'intro', language: 'de', body: 'Hallo' },
				{ kind: 'terms', language: 'de', body: 'Zahlbar' }
			],
			today
		});
		expect(saved.document.intro).toBe('Hallo');
		expect(saved.document.terms).toBe('Zahlbar');
		expect(build().document.intro).toBeNull();
	});

	it('renders the sample to a PDF with a real QR-bill', async () => {
		const bytes = unwrap(await renderDocumentPdf({ ...build(), logo: null }));
		expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
	});

	it('still renders when everything is missing', async () => {
		const sample = build({
			name: 'x',
			street: '',
			postalCode: '',
			city: '',
			iban: null,
			ibanKind: null
		});
		const bytes = unwrap(await renderDocumentPdf({ ...sample, logo: null }));
		expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
	});
});
