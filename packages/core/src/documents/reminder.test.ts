import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import {
	REMINDER_DEFAULT_FEES,
	ReminderSchema,
	defaultReminderDueOn,
	nextReminderLevel,
	reminderAmountDue
} from './reminder';

describe('reminder levels', () => {
	it('issues levels 1, 2, 3 in order and then stops', () => {
		expect(nextReminderLevel([])).toBe(1);
		expect(nextReminderLevel([{ level: 1 }])).toBe(2);
		expect(nextReminderLevel([{ level: 1 }, { level: 2 }])).toBe(3);
		expect(nextReminderLevel([{ level: 1 }, { level: 2 }, { level: 3 }])).toBeNull();
		expect(nextReminderLevel([{ level: 2 }])).toBeNull();
	});

	it('has the old default fees and a 10 day grace period', () => {
		expect(REMINDER_DEFAULT_FEES).toEqual({ 1: 0, 2: 2000, 3: 4000 });
		expect(defaultReminderDueOn(isoDate('2026-01-25'))).toBe('2026-02-04');
	});

	it('adds only the current fee to the outstanding amount', () => {
		expect(reminderAmountDue(rappen(100000), rappen(25000), rappen(2000))).toBe(77000);
		expect(reminderAmountDue(rappen(100000), rappen(0), null)).toBe(100000);
	});
});

describe('ReminderSchema', () => {
	it('rejects levels outside 1 to 3 and negative fees', () => {
		const base = {
			id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
			organisationId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
			createdAt: '2026-01-01T00:00:00Z',
			updatedAt: '2026-01-01T00:00:00Z',
			documentId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e01',
			level: 1,
			issuedOn: '2026-01-25',
			dueOn: '2026-02-04',
			fee: null,
			text: 'Bitte zahlen.',
			pdfFileId: null,
			sentAt: null,
			createdBy: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e02'
		};
		expect(ReminderSchema.safeParse(base).success).toBe(true);
		expect(ReminderSchema.safeParse({ ...base, level: 4 }).success).toBe(false);
		expect(ReminderSchema.safeParse({ ...base, fee: -100 }).success).toBe(false);
	});
});
