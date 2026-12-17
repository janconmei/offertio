import { z } from 'zod';
import { rappen, sumRappen, type Rappen } from '../shared/money';
import { IsoDateSchema, IsoDateTimeSchema, RappenSchema, UuidSchema } from '../shared/schemas';
import { EntityBaseSchema } from '../entities/base';

export const PAYMENT_METHODS = ['bank', 'cash', 'twint', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PaymentMethodSchema = z.enum(PAYMENT_METHODS);

/** Append-only. Partial and over-payments are allowed; corrections are new rows. */
export const PaymentSchema = EntityBaseSchema.extend({
	documentId: UuidSchema,
	amount: RappenSchema.refine((n) => n > 0, { message: 'Payment must be positive' }),
	paidOn: IsoDateSchema,
	method: PaymentMethodSchema.nullable(),
	reference: z.string().trim().max(200).nullable(),
	note: z.string().max(2000).nullable(),
	/** The receipt PDF for this payment, rendered on demand and then frozen. */
	receiptFileId: UuidSchema.nullable(),
	createdBy: UuidSchema,
	deletedAt: IsoDateTimeSchema.nullable()
});
export type Payment = z.infer<typeof PaymentSchema>;

export function paidTotal(payments: readonly Pick<Payment, 'amount' | 'deletedAt'>[]): Rappen {
	return sumRappen(payments.filter((p) => p.deletedAt === null).map((p) => p.amount));
}

export function outstandingAmount(total: Rappen, paid: Rappen): Rappen {
	return rappen(total - paid);
}

/** 0 to 100, floored so that 100 means fully paid; a zero total counts as paid. */
export function paidPercentage(total: Rappen, paid: Rappen): number {
	if (total <= 0) return 100;
	return Math.max(0, Math.min(100, Math.floor((paid / total) * 100)));
}
