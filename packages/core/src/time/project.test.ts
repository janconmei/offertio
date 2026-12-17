import { describe, expect, it } from 'vitest';
import {
	TimeEntrySchema,
	hoursFromMinutes,
	isBillableNow,
	isBilled,
	minutesBetween,
	timerMinutes
} from './project';

describe('time arithmetic', () => {
	it('computes minutes between two times on the same day', () => {
		expect(minutesBetween('09:00', '10:30')).toBe(90);
		expect(minutesBetween('09:00', '09:00')).toBeNull();
		expect(minutesBetween('10:00', '09:00')).toBeNull();
		expect(minutesBetween('9:00', '10:00')).toBeNull();
	});

	it('rounds timers down to whole minutes with a floor of one', () => {
		const start = new Date('2026-01-01T09:00:00Z');
		expect(timerMinutes(start, new Date('2026-01-01T09:25:59Z'))).toBe(25);
		expect(timerMinutes(start, new Date('2026-01-01T09:00:10Z'))).toBe(1);
	});

	it('converts minutes to two-decimal hours', () => {
		expect(hoursFromMinutes(90)).toBe(1.5);
		expect(hoursFromMinutes(50)).toBe(0.83);
		expect(hoursFromMinutes(0)).toBe(0);
	});
});

describe('billing state', () => {
	it('locks billed entries', () => {
		expect(isBilled({ documentLineId: null })).toBe(false);
		expect(isBilled({ documentLineId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f' as never })).toBe(
			true
		);
		expect(isBillableNow({ isBillable: true, documentLineId: null, deletedAt: null })).toBe(true);
		expect(isBillableNow({ isBillable: false, documentLineId: null, deletedAt: null })).toBe(false);
		expect(
			isBillableNow({
				isBillable: true,
				documentLineId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f' as never,
				deletedAt: null
			})
		).toBe(false);
	});
});

describe('TimeEntrySchema', () => {
	const entry = {
		id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
		organisationId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
		createdAt: '2026-01-01T00:00:00Z',
		updatedAt: '2026-01-01T00:00:00Z',
		deletedAt: null,
		projectId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e01',
		taskId: null,
		memberId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e02',
		date: '2026-01-05',
		startTime: '09:00',
		endTime: '10:30',
		durationMinutes: 90,
		description: null,
		isBillable: true,
		documentLineId: null
	};

	it('requires whole minutes within a day', () => {
		expect(TimeEntrySchema.safeParse(entry).success).toBe(true);
		expect(TimeEntrySchema.safeParse({ ...entry, durationMinutes: 0 }).success).toBe(false);
		expect(TimeEntrySchema.safeParse({ ...entry, durationMinutes: 90.5 }).success).toBe(false);
		expect(TimeEntrySchema.safeParse({ ...entry, durationMinutes: 1441 }).success).toBe(false);
		expect(TimeEntrySchema.safeParse({ ...entry, startTime: '9:00' }).success).toBe(false);
	});
});
