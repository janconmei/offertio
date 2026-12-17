import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from '../shared/schemas';
import { EntityBaseSchema } from '../entities/base';

export const FILE_KINDS = [
	'logo',
	'receipt',
	'document_pdf',
	'reminder_pdf',
	'receipt_pdf'
] as const;
export type FileKind = (typeof FILE_KINDS)[number];
export const FileKindSchema = z.enum(FILE_KINDS);

/** Finalized PDFs are stored once and never re-rendered: the customer got exactly this file. */
export const StoredFileSchema = EntityBaseSchema.extend({
	kind: FileKindSchema,
	storagePath: z.string().min(1).max(1000),
	mime: z.string().min(1).max(100),
	sizeBytes: z.number().int().min(0),
	sha256: z
		.string()
		.regex(/^[0-9a-f]{64}$/)
		.nullable()
});
export type StoredFile = z.infer<typeof StoredFileSchema>;

export const EMAIL_KINDS = ['document', 'reminder', 'receipt'] as const;
export const EmailKindSchema = z.enum(EMAIL_KINDS);
export const EMAIL_STATUSES = ['sent', 'delivered', 'bounced'] as const;
export const EmailStatusSchema = z.enum(EMAIL_STATUSES);

/** One row per send; the status is updated by the provider webhook. */
export const EmailLogSchema = EntityBaseSchema.extend({
	kind: EmailKindSchema,
	to: z.email(),
	subject: z.string().min(1).max(500),
	sentAt: IsoDateTimeSchema,
	sentBy: UuidSchema,
	documentId: UuidSchema.nullable(),
	reminderId: UuidSchema.nullable(),
	providerMessageId: z.string().max(200).nullable(),
	status: EmailStatusSchema
});
export type EmailLog = z.infer<typeof EmailLogSchema>;
