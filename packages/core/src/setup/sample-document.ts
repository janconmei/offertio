import { addDays, isoDateYear, toIsoDateTime, type IsoDate } from '../shared/dates';
import { calculateTotals } from '../documents/calculation';
import { paymentReferenceFor } from '../documents/defaults';
import { qrBillProblems } from '../pdf/qr-bill';
import type { DocumentPdfInput } from '../pdf/templates/documents';
import type { Invoice, DocumentLine } from '../documents/document';
import { buildSenderSnapshot, type ClientSnapshot } from '../documents/snapshots';
import { allocateNumber, type NumberSequence } from '../entities/numbering';
import type { Member, Organisation } from '../entities/organisation';
import type { Uuid } from '../shared/ids';
import { rappen } from '../shared/money';
import type { TextTemplate } from '../crosscutting/text-template';

/**
 * The invoice of the setup wizard's preview: real sender data, a made-up client and
 * lines, totals calculated like every other document. Nothing is stored; the bytes
 * only ever exist in the response. Missing sender fields appear as gaps on the page.
 */
export const SAMPLE_WATERMARK = 'MUSTER';

const SAMPLE_CLIENT: ClientSnapshot = {
	name: 'Muster AG',
	street: 'Musterstrasse 1',
	postalCode: '8000',
	city: 'Zürich',
	country: 'CH',
	email: null,
	vatNumber: null,
	contactName: null
};

const SAMPLE_ID = '00000000-0000-7000-8000-00000000eeee' as Uuid;
const NOW = toIsoDateTime(new Date('2000-01-01T00:00:00Z'));

const SAMPLE_LINES: readonly { name: string; quantity: number; unitPrice: number }[] = [
	{ name: 'Beratung und Konzept', quantity: 6, unitPrice: 14000 },
	{ name: 'Umsetzung', quantity: 1, unitPrice: 85000 }
];

export interface SampleDocumentInput {
	organisation: Organisation;
	member: Pick<Member, 'firstName' | 'lastName'> | null;
	/** The organisation's invoice sequence, read without allocating. */
	sequence: NumberSequence | null;
	templates: readonly Pick<TextTemplate, 'kind' | 'language' | 'body'>[];
	today: IsoDate;
}

export type SampleDocument = Omit<DocumentPdfInput, 'logo'> & { document: Invoice };

export function buildSampleDocument(input: SampleDocumentInput): SampleDocument {
	const { organisation, member, sequence, templates, today } = input;
	const vatEnabled = organisation.vatLiable;
	const vatRate = vatEnabled ? organisation.defaultVatRate : 0;
	const calculationLines = SAMPLE_LINES.map((line) => ({
		quantity: line.quantity,
		unitPrice: rappen(line.unitPrice),
		discountPct: null,
		vatRate
	}));
	const totals = calculateTotals(calculationLines, {
		vatEnabled,
		discountPct: null,
		roundTotalTo5: organisation.roundTotalTo5
	});

	const language = organisation.language;
	const text = (kind: 'intro' | 'terms') =>
		templates.find((t) => t.kind === kind && t.language === language)?.body.trim() || null;

	const allocation = sequence ? allocateNumber(sequence, isoDateYear(today)) : null;
	const number = allocation?.ok ? allocation.value.number : 'Muster';
	const reference = paymentReferenceFor(organisation.ibanKind, {
		issueDate: today,
		sequenceValue: allocation?.ok ? allocation.value.value : 1
	});

	const sender = buildSenderSnapshot(organisation, member);
	const companyMissing =
		!organisation.name.trim() || organisation.name.trim() === organisation.email.trim();
	const problems = qrBillProblems(sender);
	const qrReady = problems.length === 0 && !companyMissing;

	const lines: DocumentLine[] = SAMPLE_LINES.map((line, index) => ({
		id: SAMPLE_ID,
		organisationId: organisation.id,
		createdAt: NOW,
		updatedAt: NOW,
		documentId: SAMPLE_ID,
		position: index + 1,
		name: line.name,
		description: null,
		quantity: line.quantity,
		unit: index === 0 ? 'hour' : 'flat',
		unitPrice: rappen(line.unitPrice),
		discountPct: null,
		vatRate,
		lineTotal: totals.lineTotals[index] ?? rappen(0),
		catalogItemId: null,
		projectId: null
	}));

	const document: Invoice = {
		id: SAMPLE_ID,
		organisationId: organisation.id,
		createdAt: NOW,
		updatedAt: NOW,
		deletedAt: null,
		pipelineId: SAMPLE_ID,
		number,
		issueDate: today,
		language,
		currency: organisation.currency,
		intro: text('intro'),
		notes: null,
		terms: text('terms'),
		discountPct: null,
		discountName: null,
		vatEnabled,
		subtotal: totals.subtotal,
		discountAmount: totals.discountAmount,
		vatTotal: totals.vatTotal,
		roundingAmount: totals.roundingAmount,
		total: totals.total,
		vatBreakdown: totals.vatBreakdown,
		sourceDocumentId: null,
		senderSnapshot: null,
		clientSnapshot: null,
		finalizedAt: null,
		sentAt: null,
		pdfFileId: null,
		createdBy: SAMPLE_ID,
		type: 'invoice',
		status: 'draft',
		dueDate: addDays(today, organisation.defaultPaymentTermsDays),
		paymentTermsDays: organisation.defaultPaymentTermsDays,
		qrReferenceType: reference.type,
		qrReference: reference.reference
	};

	return {
		document,
		lines,
		title: 'Musterrechnung',
		sender: {
			...sender,
			name: companyMissing ? '[Firmenname]' : sender.name,
			street: sender.street.trim() || '[Strasse und Nr.]',
			postalCode: sender.postalCode.trim() || '[PLZ]',
			city: sender.city.trim() || '[Ort]',
			email: sender.email || '[E-Mail]'
		},
		client: SAMPLE_CLIENT,
		preview: true,
		watermark: SAMPLE_WATERMARK,
		samplePaymentPart: qrReady,
		paymentPartGap: qrReady
			? undefined
			: 'Hier erscheint dein QR-Zahlteil, sobald Firma, Adresse und IBAN erfasst sind.'
	};
}
