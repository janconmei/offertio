import { z } from 'zod';
import {
	IsoDateSchema,
	NameSchema,
	PercentSchema,
	QuantitySchema,
	RappenSchema,
	RichTextSchema,
	UuidSchema
} from '../../shared/schemas';
import { CurrentVatRateSchema } from '../../swiss/vat';
import { AddressSchema, DocumentTypeSchema, UnitSchema } from '../../entities/base';

/** A line as the client sends it; totals are always computed by the core. */
export const LineInputSchema = z.object({
	/**
	 * Id of an existing line of the same document. Keeping it keeps billed time
	 * entries attached to the line (Invariante 10); unknown ids get a fresh one.
	 */
	id: UuidSchema.optional(),
	name: NameSchema,
	description: z.string().max(10_000).nullish(),
	quantity: QuantitySchema,
	unit: UnitSchema,
	/** Omitted on delivery notes. */
	unitPrice: RappenSchema.nullish(),
	discountPct: PercentSchema.nullish(),
	/** Defaults to the organisation's default rate; forced to 0 without VAT. */
	vatRate: CurrentVatRateSchema.nullish(),
	catalogItemId: UuidSchema.nullish(),
	projectId: UuidSchema.nullish()
});
export type LineInput = z.infer<typeof LineInputSchema>;

const DocumentTextFieldsSchema = z.object({
	issueDate: IsoDateSchema.optional(),
	intro: RichTextSchema.nullable().optional(),
	notes: RichTextSchema.nullable().optional(),
	terms: RichTextSchema.nullable().optional(),
	discountPct: PercentSchema.nullable().optional(),
	discountName: z.string().trim().max(100).nullable().optional()
});

export const CreateDocumentInputSchema = DocumentTextFieldsSchema.extend({
	pipelineId: UuidSchema,
	type: DocumentTypeSchema,
	lines: z.array(LineInputSchema).max(500),
	/** Offer only; defaults to issue date + 30 days. */
	validUntil: IsoDateSchema.optional(),
	/** Invoice only; defaults to client, then organisation. */
	paymentTermsDays: z.number().int().min(0).max(365).optional(),
	/** Delivery note only; defaults to the issue date. */
	deliveryDate: IsoDateSchema.optional(),
	deliveryAddress: AddressSchema.extend({ name: z.string() }).nullable().optional(),
	/** Credit note only: the finalized invoice being corrected. */
	correctsDocumentId: UuidSchema.optional(),
	/** The offer this document was derived from. */
	sourceDocumentId: UuidSchema.optional()
});
export type CreateDocumentInput = z.infer<typeof CreateDocumentInputSchema>;

export const UpdateDraftDocumentInputSchema = DocumentTextFieldsSchema.extend({
	documentId: UuidSchema,
	/** Replaces all lines when present. */
	lines: z.array(LineInputSchema).max(500).optional(),
	validUntil: IsoDateSchema.optional(),
	paymentTermsDays: z.number().int().min(0).max(365).optional(),
	deliveryDate: IsoDateSchema.optional(),
	deliveryAddress: AddressSchema.extend({ name: z.string() }).nullable().optional()
});
export type UpdateDraftDocumentInput = z.infer<typeof UpdateDraftDocumentInputSchema>;

export const RecordPaymentInputSchema = z.object({
	documentId: UuidSchema,
	amount: RappenSchema.refine((n) => n > 0, { message: 'Payment must be positive' }),
	paidOn: IsoDateSchema,
	method: z.enum(['bank', 'cash', 'twint', 'other']).optional(),
	reference: z.string().trim().max(200).optional(),
	note: z.string().max(2000).optional()
});
export type RecordPaymentInput = z.infer<typeof RecordPaymentInputSchema>;

export const CreateReminderInputSchema = z.object({
	documentId: UuidSchema,
	issuedOn: IsoDateSchema.optional(),
	dueOn: IsoDateSchema.optional(),
	/** Defaults per level: 0, CHF 20, CHF 40. */
	fee: RappenSchema.refine((n) => n >= 0).optional(),
	text: z.string().max(10_000).optional()
});
export type CreateReminderInput = z.infer<typeof CreateReminderInputSchema>;
