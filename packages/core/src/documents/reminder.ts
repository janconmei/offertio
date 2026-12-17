import { z } from 'zod';
import { addDays, type IsoDate } from '../shared/dates';
import { rappen, type Rappen } from '../shared/money';
import {
	IsoDateSchema,
	IsoDateTimeSchema,
	NonNegativeRappenSchema,
	UuidSchema
} from '../shared/schemas';
import { EntityBaseSchema } from '../entities/base';

export const REMINDER_LEVELS = [1, 2, 3] as const;
export type ReminderLevel = (typeof REMINDER_LEVELS)[number];
export const ReminderLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

/** Zahlungserinnerung, 1. Mahnung, 2. Mahnung. */
export const ReminderSchema = EntityBaseSchema.extend({
	documentId: UuidSchema,
	level: ReminderLevelSchema,
	issuedOn: IsoDateSchema,
	dueOn: IsoDateSchema,
	fee: NonNegativeRappenSchema.nullable(),
	/** Snapshot of the text template at creation. */
	text: z.string().max(10_000),
	pdfFileId: UuidSchema.nullable(),
	sentAt: IsoDateTimeSchema.nullable(),
	createdBy: UuidSchema
});
export type Reminder = z.infer<typeof ReminderSchema>;

/** Defaults carried over from the old app: no fee on the first reminder, then CHF 20 and 40. */
export const REMINDER_DEFAULT_FEES: Record<ReminderLevel, Rappen> = {
	1: rappen(0),
	2: rappen(2000),
	3: rappen(4000)
};

export const REMINDER_DEFAULT_GRACE_DAYS = 10;

/** Levels are strictly sequential; null once all three were issued. */
export function nextReminderLevel(
	existing: readonly Pick<Reminder, 'level'>[]
): ReminderLevel | null {
	// Strictly sequential: existing levels must be exactly 1..n; a gap is a data error.
	const levels = [...new Set(existing.map((r) => r.level))].sort((a, b) => a - b);
	const contiguous = levels.every((level, i) => level === i + 1);
	if (!contiguous || levels.length >= 3) return null;
	return (levels.length + 1) as ReminderLevel;
}

export function defaultReminderDueOn(issuedOn: IsoDate): IsoDate {
	return addDays(issuedOn, REMINDER_DEFAULT_GRACE_DAYS);
}

/**
 * Amount to pay on the reminder: outstanding balance plus this reminder's fee.
 * Earlier fees are not compounded (matches the old PDFs).
 */
export function reminderAmountDue(invoiceTotal: Rappen, paid: Rappen, fee: Rappen | null): Rappen {
	return rappen(invoiceTotal - paid + (fee ?? 0));
}
