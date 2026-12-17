import { describe, expect, it } from 'vitest';
import {
	chf,
	createdAndChanged,
	date,
	displayStatus,
	formatQrReference,
	hours,
	minutesToInput,
	monthRange,
	parseChf,
	parseDurationToMinutes,
	paymentPercent,
	rappenToInput,
	greetingFor
} from './index';

describe('money', () => {
	it('formats Rappen with apostrophe grouping and sign', () => {
		expect(chf(0)).toBe('CHF 0.00');
		expect(chf(123456)).toBe('CHF 1’234.56');
		expect(chf(-5)).toBe('-CHF 0.05');
	});
	it('parses Swiss inputs into Rappen', () => {
		expect(parseChf("1'234.50")).toBe(123450);
		expect(parseChf('1’234,5')).toBe(123450);
		expect(parseChf('150')).toBe(15000);
		expect(parseChf('0.1')).toBe(10);
		expect(parseChf('')).toBeNull();
		expect(parseChf('abc')).toBeNull();
		expect(rappenToInput(15000)).toBe('150.00');
		expect(rappenToInput(null)).toBe('');
	});
});

describe('time', () => {
	it('parses durations in several notations', () => {
		expect(parseDurationToMinutes('1:30')).toBe(90);
		expect(parseDurationToMinutes('1.5')).toBe(90);
		expect(parseDurationToMinutes('1,25')).toBe(75);
		expect(parseDurationToMinutes('45m')).toBe(45);
		expect(parseDurationToMinutes('2h')).toBe(120);
		expect(parseDurationToMinutes('0')).toBeNull();
		expect(parseDurationToMinutes('x')).toBeNull();
		expect(minutesToInput(90)).toBe('1:30');
		expect(hours(605)).toBe('10:05 h');
	});
	it('builds month ranges across year boundaries', () => {
		expect(monthRange('2026-12-15')).toEqual({
			from: '2026-12-01',
			to: '2026-12-31',
			label: 'Dezember 2026',
			previous: '2026-11-01',
			next: '2027-01-01'
		});
		expect(monthRange('2028-02-03').to).toBe('2028-02-29');
		expect(monthRange('2026-01-31').previous).toBe('2025-12-01');
	});
	it('formats ISO dates as dd.mm.yyyy', () => {
		expect(date('2026-03-01')).toBe('01.03.2026');
		expect(date(null)).toBe('');
	});
});

describe('displayStatus', () => {
	it('derives overdue and expired from dates, never from storage', () => {
		const today = '2026-03-10';
		expect(displayStatus({ type: 'invoice', status: 'sent', dueDate: '2026-03-09' }, today)).toBe(
			'overdue'
		);
		expect(displayStatus({ type: 'invoice', status: 'sent', dueDate: '2026-03-10' }, today)).toBe(
			'sent'
		);
		expect(displayStatus({ type: 'invoice', status: 'paid', dueDate: '2026-01-01' }, today)).toBe(
			'paid'
		);
		expect(displayStatus({ type: 'offer', status: 'sent', validUntil: '2026-03-01' }, today)).toBe(
			'expired'
		);
		expect(
			displayStatus({ type: 'offer', status: 'accepted', validUntil: '2026-03-01' }, today)
		).toBe('accepted');
	});
});

describe('formatQrReference()', () => {
	it('groups a QR reference from the right in blocks of five', () => {
		expect(formatQrReference('210000000003139471430009017')).toBe(
			'21 00000 00003 13947 14300 09017'
		);
	});
	it('groups a creditor reference from the left in blocks of four', () => {
		expect(formatQrReference('RF18539007547034')).toBe('RF18 5390 0754 7034');
	});
});

describe('paymentPercent()', () => {
	it('is whole percent, rounded down so an open invoice never shows 100', () => {
		expect(paymentPercent(0, 10000)).toBe(0);
		expect(paymentPercent(3333, 10000)).toBe(33);
		expect(paymentPercent(9999, 10000)).toBe(99);
		expect(paymentPercent(10000, 10000)).toBe(100);
	});
	it('stops at 100 and copes with a zero total', () => {
		expect(paymentPercent(12000, 10000)).toBe(100);
		expect(paymentPercent(0, 0)).toBe(0);
	});
});

describe('createdAndChanged', () => {
	it('names both moments in Swiss time', () => {
		expect(createdAndChanged('2026-03-01T09:30:00Z', '2026-04-02T23:30:00Z')).toBe(
			'Erstellt 01.03.26, 10:30 · Geändert 03.04.26, 01:30'
		);
	});

	it('leaves out a change that never happened', () => {
		expect(createdAndChanged('2026-03-01T09:30:00Z', '2026-03-01T09:30:00Z')).toBe(
			'Erstellt 01.03.26, 10:30'
		);
	});
});

describe('greetingFor()', () => {
	const at = (iso: string) => greetingFor(new Date(iso));

	it('follows the time of day in Zurich, not the server or UTC', () => {
		// 07:30 UTC is 08:30 in Zurich (winter), 21:30 UTC is 22:30.
		expect(at('2026-11-10T07:30:00Z')).toBe('Guten Morgen');
		expect(at('2026-11-10T12:00:00Z')).toBe('Guten Tag');
		expect(at('2026-11-10T21:30:00Z')).toBe('Guten Abend');
	});

	it('switches at 11 and at 17 o’clock', () => {
		expect(at('2026-11-10T09:59:00Z')).toBe('Guten Morgen');
		expect(at('2026-11-10T10:00:00Z')).toBe('Guten Tag');
		expect(at('2026-11-10T15:59:00Z')).toBe('Guten Tag');
		expect(at('2026-11-10T16:00:00Z')).toBe('Guten Abend');
	});

	it('greets with good morning right after midnight', () => {
		expect(at('2026-11-09T23:30:00Z')).toBe('Guten Morgen');
	});
});
