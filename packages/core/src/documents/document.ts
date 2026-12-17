import { z } from 'zod';
import {
	CurrencySchema,
	IsoDateSchema,
	IsoDateTimeSchema,
	LanguageSchema,
	NameSchema,
	PercentSchema,
	QuantitySchema,
	RappenSchema,
	RichTextSchema,
	UuidSchema
} from '../shared/schemas';
import { domainError, err, ok, type Result } from '../shared/result';
import {
	isValidQrReference,
	isValidScorReference,
	QrReferenceTypeSchema
} from '../swiss/qr-reference';
import { VatRateSchema } from '../swiss/vat';
import {
	AddressSchema,
	DocumentTypeSchema,
	SoftDeletableSchema,
	UnitSchema
} from '../entities/base';
import { VatBreakdownEntrySchema } from './calculation';
import { ClientSnapshotSchema, SenderSnapshotSchema } from './snapshots';

// ---------------------------------------------------------------------------
// Status values per type (docs/datenmodell.md, "Status je Typ")
// ---------------------------------------------------------------------------

export const OFFER_STATUSES = [
	'draft',
	'sent',
	'accepted',
	'rejected',
	'expired',
	'cancelled'
] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];
export const OfferStatusSchema = z.enum(OFFER_STATUSES);

/** Stored invoice statuses. `overdue` is never stored, see status.ts. */
export const INVOICE_STATUSES = ['draft', 'sent', 'partially_paid', 'paid', 'cancelled'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const InvoiceStatusSchema = z.enum(INVOICE_STATUSES);

export const DELIVERY_NOTE_STATUSES = ['draft', 'delivered'] as const;
export type DeliveryNoteStatus = (typeof DELIVERY_NOTE_STATUSES)[number];
export const DeliveryNoteStatusSchema = z.enum(DELIVERY_NOTE_STATUSES);

export const CREDIT_NOTE_STATUSES = ['draft', 'issued'] as const;
export type CreditNoteStatus = (typeof CREDIT_NOTE_STATUSES)[number];
export const CreditNoteStatusSchema = z.enum(CREDIT_NOTE_STATUSES);

export type DocumentStatus = OfferStatus | InvoiceStatus | DeliveryNoteStatus | CreditNoteStatus;

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

export const DocumentLineSchema = z.object({
	id: UuidSchema,
	organisationId: UuidSchema,
	createdAt: IsoDateTimeSchema,
	updatedAt: IsoDateTimeSchema,
	documentId: UuidSchema,
	position: z.number().int().min(1),
	name: NameSchema,
	description: z.string().max(10_000).nullable(),
	quantity: QuantitySchema,
	unit: UnitSchema,
	/** Null only on delivery notes. */
	unitPrice: RappenSchema.nullable(),
	discountPct: PercentSchema.nullable(),
	/** 0 when the document has vatEnabled false. */
	vatRate: VatRateSchema,
	lineTotal: RappenSchema,
	/** Provenance only; name and price were copied. */
	catalogItemId: UuidSchema.nullable(),
	/** Provenance of billed time; the time entries point back at this line. */
	projectId: UuidSchema.nullable()
});
export type DocumentLine = z.infer<typeof DocumentLineSchema>;

// Snapshots taken at finalization live in snapshots.ts (Invariante 11).
export { ClientSnapshotSchema, SenderSnapshotSchema } from './snapshots';
export type { ClientSnapshot, SenderSnapshot } from './snapshots';

// ---------------------------------------------------------------------------
// Documents: one row per type, discriminated on `type`
// ---------------------------------------------------------------------------

const DocumentCommonSchema = SoftDeletableSchema.extend({
	pipelineId: UuidSchema,
	/** Null until finalized. */
	number: z.string().nullable(),
	issueDate: IsoDateSchema,
	language: LanguageSchema,
	currency: CurrencySchema,
	intro: RichTextSchema.nullable(),
	notes: RichTextSchema.nullable(),
	terms: RichTextSchema.nullable(),
	discountPct: PercentSchema.nullable(),
	discountName: z.string().trim().max(100).nullable(),
	/** Snapshot of organisations.vatLiable at creation. */
	vatEnabled: z.boolean(),
	subtotal: RappenSchema,
	discountAmount: RappenSchema,
	vatTotal: RappenSchema,
	roundingAmount: RappenSchema,
	total: RappenSchema,
	vatBreakdown: z.array(VatBreakdownEntrySchema),
	/** The offer this invoice or delivery note was derived from. */
	sourceDocumentId: UuidSchema.nullable(),
	senderSnapshot: SenderSnapshotSchema.nullable(),
	clientSnapshot: ClientSnapshotSchema.nullable(),
	finalizedAt: IsoDateTimeSchema.nullable(),
	sentAt: IsoDateTimeSchema.nullable(),
	pdfFileId: UuidSchema.nullable(),
	createdBy: UuidSchema
});

export const OfferSchema = DocumentCommonSchema.extend({
	type: z.literal('offer'),
	status: OfferStatusSchema,
	validUntil: IsoDateSchema,
	acceptedAt: IsoDateTimeSchema.nullable(),
	rejectedAt: IsoDateTimeSchema.nullable()
});
export type Offer = z.infer<typeof OfferSchema>;

export { QrReferenceTypeSchema };

export const InvoiceSchema = DocumentCommonSchema.extend({
	type: z.literal('invoice'),
	status: InvoiceStatusSchema,
	dueDate: IsoDateSchema,
	paymentTermsDays: z.number().int().min(0).max(365),
	/** Set at finalization from the organisation's IBAN kind. */
	qrReferenceType: QrReferenceTypeSchema.nullable(),
	qrReference: z.string().nullable()
});
export type Invoice = z.infer<typeof InvoiceSchema>;

export const DeliveryNoteSchema = DocumentCommonSchema.extend({
	type: z.literal('delivery_note'),
	status: DeliveryNoteStatusSchema,
	deliveryDate: IsoDateSchema,
	/** Null means the client's address. */
	deliveryAddress: AddressSchema.extend({ name: z.string() }).nullable(),
	deliveredAt: IsoDateTimeSchema.nullable()
});
export type DeliveryNote = z.infer<typeof DeliveryNoteSchema>;

export const CreditNoteSchema = DocumentCommonSchema.extend({
	type: z.literal('credit_note'),
	status: CreditNoteStatusSchema,
	/** The invoice this credit note corrects (Invariante 9). */
	correctsDocumentId: UuidSchema
});
export type CreditNote = z.infer<typeof CreditNoteSchema>;

const DocumentUnionSchema = z.discriminatedUnion('type', [
	OfferSchema,
	InvoiceSchema,
	DeliveryNoteSchema,
	CreditNoteSchema
]);
type DocumentShape = z.infer<typeof DocumentUnionSchema>;

/**
 * Cross-field rules every stored document must satisfy (Invarianten 1, 2, 7, 11):
 * finalized <=> not draft; finalized => number and snapshots; draft => no number;
 * finalized invoice => reference type set and the reference valid for its type.
 * NON keeps whatever the migration carried over from the old app.
 */
export function documentInvariantIssues(doc: DocumentShape): { path: string; message: string }[] {
	const issues: { path: string; message: string }[] = [];
	const finalized = doc.finalizedAt !== null;
	if (finalized && doc.status === 'draft')
		issues.push({ path: 'status', message: 'Finalized documents are not drafts' });
	// A draft can be cancelled without ever being finalized (Status je Typ: "cancelled nur aus draft").
	if (!finalized && doc.status !== 'draft' && doc.status !== 'cancelled')
		issues.push({ path: 'finalizedAt', message: 'Only finalized documents leave draft' });
	if (finalized && doc.number === null)
		issues.push({ path: 'number', message: 'Finalized documents carry a number' });
	if (!finalized && doc.number !== null)
		issues.push({ path: 'number', message: 'Drafts have no number' });
	if (finalized && doc.senderSnapshot === null)
		issues.push({ path: 'senderSnapshot', message: 'Missing at finalization' });
	if (finalized && doc.clientSnapshot === null)
		issues.push({ path: 'clientSnapshot', message: 'Missing at finalization' });
	if (doc.type === 'invoice') {
		if (finalized && doc.qrReferenceType === null) {
			issues.push({
				path: 'qrReferenceType',
				message: 'Finalized invoices carry a reference type'
			});
		}
		if (doc.qrReferenceType === 'QRR' && !isValidQrReference(doc.qrReference ?? '')) {
			issues.push({ path: 'qrReference', message: 'Not a valid QRR reference' });
		}
		if (doc.qrReferenceType === 'SCOR' && !isValidScorReference(doc.qrReference ?? '')) {
			issues.push({ path: 'qrReference', message: 'Not a valid SCOR reference' });
		}
	}
	return issues;
}

export const DocumentSchema = DocumentUnionSchema.superRefine((doc, ctx) => {
	for (const issue of documentInvariantIssues(doc)) {
		ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
	}
});
export type Document = DocumentShape;

/**
 * Per-type line rules (document_lines table): prices only on priced documents,
 * rate 0 when the document has no VAT, positions 1..n without gaps.
 */
export function validateLines(
	document: Pick<Document, 'type' | 'vatEnabled' | 'id'>,
	lines: readonly DocumentLine[]
): Result<void> {
	const priced = hasPrices(document.type);
	const sorted = [...lines].sort((a, b) => a.position - b.position);
	for (const [i, line] of sorted.entries()) {
		if (line.documentId !== document.id) {
			return err(
				domainError('validation', 'Line belongs to another document', { lineId: line.id })
			);
		}
		if (line.position !== i + 1) {
			return err(
				domainError('validation', 'Line positions must be 1..n without gaps', { lineId: line.id })
			);
		}
		if (priced && line.unitPrice === null) {
			return err(
				domainError('validation', 'Priced documents need a unit price on every line', {
					lineId: line.id
				})
			);
		}
		if (!priced && (line.unitPrice !== null || line.discountPct !== null || line.lineTotal !== 0)) {
			return err(
				domainError('validation', 'Delivery note lines carry no prices', { lineId: line.id })
			);
		}
		if (!document.vatEnabled && line.vatRate !== 0) {
			return err(
				domainError('validation', 'VAT rate must be 0 when the document has no VAT', {
					lineId: line.id
				})
			);
		}
	}
	return ok(undefined);
}

export type DocumentOfType<T extends Document['type']> = Extract<Document, { type: T }>;

export function isFinalized(document: Pick<Document, 'finalizedAt'>): boolean {
	return document.finalizedAt !== null;
}

export function isInvoice(document: Document): document is Invoice {
	return document.type === 'invoice';
}

export function isOffer(document: Document): document is Offer {
	return document.type === 'offer';
}

/** Fields that freeze at finalization (Invariante 1). */
export const FROZEN_AFTER_FINALIZE = [
	'number',
	'issueDate',
	'language',
	'currency',
	'intro',
	'notes',
	'terms',
	'discountPct',
	'discountName',
	'vatEnabled',
	'subtotal',
	'discountAmount',
	'vatTotal',
	'roundingAmount',
	'total',
	'vatBreakdown',
	'senderSnapshot',
	'clientSnapshot',
	'pdfFileId',
	'validUntil',
	'dueDate',
	'paymentTermsDays',
	'qrReferenceType',
	'qrReference',
	'deliveryDate',
	'deliveryAddress',
	'correctsDocumentId'
] as const satisfies readonly (
	keyof Offer | keyof Invoice | keyof DeliveryNote | keyof CreditNote
)[];

export type FrozenField = (typeof FROZEN_AFTER_FINALIZE)[number];

/** Which document types carry prices on their lines. */
export function hasPrices(type: z.infer<typeof DocumentTypeSchema>): boolean {
	return type !== 'delivery_note';
}

// ---------------------------------------------------------------------------
// Pipeline (Vorgang)
// ---------------------------------------------------------------------------

export const PIPELINE_STATUSES = ['draft', 'in_progress', 'completed', 'needs_attention'] as const;
export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];
export const PipelineStatusSchema = z.enum(PIPELINE_STATUSES);

export const PipelineSchema = SoftDeletableSchema.extend({
	clientId: UuidSchema,
	title: NameSchema,
	projectId: UuidSchema.nullable(),
	/** Derived from the documents, see status.ts. */
	status: PipelineStatusSchema,
	archivedAt: IsoDateTimeSchema.nullable()
});
export type Pipeline = z.infer<typeof PipelineSchema>;
