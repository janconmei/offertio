import { describe, expect, it } from 'vitest';
import { resolvePeriod } from './period';

describe('resolvePeriod', () => {
	it('spans a whole calendar year', () => {
		expect(resolvePeriod({ mode: 'year', year: '2025' })).toEqual({
			from: '2025-01-01',
			to: '2025-12-31',
			label: '2025',
			fileSuffix: '2025'
		});
	});

	it('covers the whole history without a date in the file name', () => {
		expect(resolvePeriod({ mode: 'all' })).toEqual({
			from: '2000-01-01',
			to: '2100-12-31',
			label: 'alle Jahre',
			fileSuffix: 'alle'
		});
	});

	it('takes a custom range as given', () => {
		expect(resolvePeriod({ mode: 'custom', from: '2026-02-01', to: '2026-03-15' })).toEqual({
			from: '2026-02-01',
			to: '2026-03-15',
			label: '01.02.2026 bis 15.03.2026',
			fileSuffix: '2026-02-01_2026-03-15'
		});
	});

	it('allows a single day', () => {
		expect(resolvePeriod({ mode: 'custom', from: '2026-02-01', to: '2026-02-01' })).not.toBeNull();
	});

	it('has no period while the range is incomplete or reversed', () => {
		expect(resolvePeriod({ mode: 'custom', from: '', to: '2026-03-15' })).toBeNull();
		expect(resolvePeriod({ mode: 'custom', from: '2026-03-15', to: '' })).toBeNull();
		expect(resolvePeriod({ mode: 'custom', from: '2026-03-16', to: '2026-03-15' })).toBeNull();
	});
});
