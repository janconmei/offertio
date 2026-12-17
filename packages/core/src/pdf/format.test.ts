import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import {
	clientAddressLines,
	formatAddressLines,
	formatAmount,
	formatMoney,
	formatPdfDate,
	formatQuantity,
	formatQuantityNumber
} from './format';

describe('PDF formatting', () => {
	it('prints Swiss dates and money', () => {
		expect(formatPdfDate(isoDate('2026-01-27'))).toBe('27.01.2026');
		expect(formatMoney(rappen(123450))).toBe('CHF 1’234.50');
		expect(formatAmount(rappen(5))).toBe('0.05');
	});

	it('prints quantities with unit labels like the old PDFs', () => {
		expect(formatQuantity(10, 'piece')).toBe('10 Stk');
		expect(formatQuantity(5.5, 'hour')).toBe('5.5 Std');
		expect(formatQuantity(1.25, 'day')).toBe('1.25 Tage');
		expect(formatQuantity(1, 'flat')).toBe('1 Pauschal');
		expect(formatQuantityNumber(2.5)).toBe('2.5');
		expect(formatQuantityNumber(1234.5)).toBe('1’234.5');
		expect(formatQuantityNumber(12000)).toBe('12’000');
	});

	it('builds address blocks without blank lines', () => {
		expect(
			formatAddressLines({ street: 'Weg 1', postalCode: '8000', city: 'Zürich' }, 'Studio')
		).toEqual(['Studio', 'Weg 1', '8000 Zürich']);
		expect(formatAddressLines({ street: null, postalCode: '8000', city: 'Zürich' })).toEqual([
			'8000 Zürich'
		]);
		expect(
			clientAddressLines({
				name: 'Kunde AG',
				street: 'Bahnhofstrasse 1',
				postalCode: '3000',
				city: 'Bern',
				country: 'CH',
				email: null,
				vatNumber: null,
				contactName: 'Lea Keller'
			})
		).toEqual(['Kunde AG', 'Bahnhofstrasse 1', '3000 Bern']);
	});
});
