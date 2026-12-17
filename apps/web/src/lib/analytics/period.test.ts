import { describe, expect, it } from 'vitest';
import {
	ALL_PERIOD,
	CUSTOM_PERIOD,
	analyticsHref,
	bucketLabels,
	parseFilters,
	parsePeriod,
	periodQuery,
	reportPath
} from './period';

const today = '2026-11-10';
const params = (query: string) => new URLSearchParams(query);

describe('parsePeriod', () => {
	it('defaults to the current year and accepts a year or the whole history', () => {
		expect(parsePeriod(params(''), today).key).toBe('2026');
		expect(parsePeriod(params('zeitraum=nonsense'), today).key).toBe('2026');
		expect(parsePeriod(params('zeitraum=2024'), today)).toMatchObject({
			key: '2024',
			from: '2024-01-01',
			to: '2024-12-31'
		});
		expect(parsePeriod(params(`zeitraum=${ALL_PERIOD}`), today)).toMatchObject({
			key: ALL_PERIOD,
			from: null,
			to: null
		});
	});

	it('knows the presets of the old app', () => {
		expect(parsePeriod(params('zeitraum=dieser-monat'), today)).toMatchObject({
			from: '2026-11-01',
			to: '2026-11-30'
		});
		expect(parsePeriod(params('zeitraum=letzter-monat'), today)).toMatchObject({
			from: '2026-10-01',
			to: '2026-10-31'
		});
		expect(parsePeriod(params('zeitraum=dieses-quartal'), today)).toMatchObject({
			from: '2026-10-01',
			to: '2026-12-31'
		});
		expect(parsePeriod(params('zeitraum=letzte-12-monate'), today)).toMatchObject({
			from: '2025-12-01',
			to: today
		});
	});

	it('crosses the turn of the year', () => {
		expect(parsePeriod(params('zeitraum=letzter-monat'), '2026-01-15')).toMatchObject({
			from: '2025-12-01',
			to: '2025-12-31'
		});
	});

	it('takes a custom range only when it is valid and in order', () => {
		const good = parsePeriod(
			params(`zeitraum=${CUSTOM_PERIOD}&von=2026-02-01&bis=2026-03-15`),
			today
		);
		expect(good).toMatchObject({ key: CUSTOM_PERIOD, from: '2026-02-01', to: '2026-03-15' });
		expect(
			parsePeriod(params(`zeitraum=${CUSTOM_PERIOD}&von=2026-04-01&bis=2026-03-15`), today).key
		).toBe('2026');
		expect(
			parsePeriod(params(`zeitraum=${CUSTOM_PERIOD}&von=kaputt&bis=2026-03-15`), today).key
		).toBe('2026');
	});

	it('names the period for headings and empty states', () => {
		expect(parsePeriod(params('zeitraum=2024'), today).within).toBe('in 2024');
		expect(parsePeriod(params(`zeitraum=${ALL_PERIOD}`), today).within).toBe('in allen Jahren');
		expect(parsePeriod(params('zeitraum=letzter-monat'), today).within).toBe('im letzten Monat');
	});
});

describe('filters and links', () => {
	const uuid = '018f3a2e-1111-7222-8333-444455556666';

	it('drops values the API would refuse', () => {
		expect(parseFilters(params(`kunde=${uuid}&kategorie=travel&projekt=${uuid}`))).toEqual({
			clientId: uuid,
			category: 'travel',
			projectId: uuid
		});
		expect(parseFilters(params('kunde=1&kategorie=unbekannt&projekt='))).toEqual({
			clientId: null,
			category: null,
			projectId: null
		});
	});

	it('builds the report request', () => {
		const period = parsePeriod(params('zeitraum=2024'), today);
		expect(periodQuery(period)).toBe('from=2024-01-01&to=2024-12-31');
		expect(reportPath(period, { clientId: uuid, category: null, projectId: null })).toBe(
			`/reports/analytics?from=2024-01-01&to=2024-12-31&clientId=${uuid}`
		);
		expect(
			reportPath(parsePeriod(params(`zeitraum=${ALL_PERIOD}`), today), {
				clientId: null,
				category: 'office',
				projectId: null
			})
		).toBe('/reports/analytics?category=office');
	});

	it('keeps the other filters when one changes', () => {
		expect(analyticsHref(params('zeitraum=2024&kunde=a'), { kategorie: 'travel' })).toBe(
			'/analysen?zeitraum=2024&kunde=a&kategorie=travel'
		);
		expect(analyticsHref(params('zeitraum=2024&kunde=a'), { kunde: null })).toBe(
			'/analysen?zeitraum=2024'
		);
		expect(
			analyticsHref(params('kunde=a&von=x&bis=y&zeitraum=eigen'), {
				zeitraum: '2024',
				von: null,
				bis: null
			})
		).toBe('/analysen?kunde=a&zeitraum=2024');
	});
});

describe('bucketLabels', () => {
	it('names months and years', () => {
		expect(bucketLabels('year', ['2025', '2026'])).toEqual(['2025', '2026']);
		expect(bucketLabels('month', ['2025-12', '2026-01'])).toEqual(['Dez', 'Jan']);
	});

	it('adds the year once a chart runs longer than twelve months', () => {
		const keys = Array.from({ length: 13 }, (_, i) =>
			i < 12 ? `2025-${String(i + 1).padStart(2, '0')}` : '2026-01'
		);
		const labels = bucketLabels('month', keys);
		expect(labels[0]).toBe('Jan 25');
		expect(labels[12]).toBe('Jan 26');
	});
});
