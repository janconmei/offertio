import { EXPENSE_CATEGORY_LABELS } from '$lib/format';

export const ALL_PERIOD = 'gesamt';
export const CUSTOM_PERIOD = 'eigen';

export const PERIOD_PRESETS = [
	{ key: 'dieser-monat', label: 'Dieser Monat' },
	{ key: 'letzter-monat', label: 'Letzter Monat' },
	{ key: 'dieses-quartal', label: 'Dieses Quartal' },
	{ key: 'letzte-12-monate', label: 'Letzte 12 Monate' }
] as const;

const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Period {
	key: string;
	/** Both null for the whole history. */
	from: string | null;
	to: string | null;
	/** Reads after a noun: «Kein Umsatz in 2024». */
	within: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const lastDayOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const monthStart = (year: number, month: number) => `${year}-${pad(month)}-01`;
const monthEnd = (year: number, month: number) =>
	`${year}-${pad(month)}-${pad(lastDayOf(year, month))}`;

function yearPeriod(year: string): Period {
	return { key: year, from: `${year}-01-01`, to: `${year}-12-31`, within: `in ${year}` };
}

/** Months running backwards from a month, across the turn of the year. */
function monthsBefore(year: number, month: number, back: number): { year: number; month: number } {
	const zeroBased = year * 12 + (month - 1) - back;
	return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 };
}

function isValidDate(value: string | null): value is string {
	return value !== null && ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));
}

/** Reads the `zeitraum` parameter; anything unknown means the current year. */
export function parsePeriod(params: URLSearchParams, today: string): Period {
	const key = params.get('zeitraum');
	const year = Number(today.slice(0, 4));
	const month = Number(today.slice(5, 7));
	switch (key) {
		case ALL_PERIOD:
			return { key: ALL_PERIOD, from: null, to: null, within: 'in allen Jahren' };
		case 'dieser-monat':
			return {
				key,
				from: monthStart(year, month),
				to: monthEnd(year, month),
				within: 'in diesem Monat'
			};
		case 'letzter-monat': {
			const last = monthsBefore(year, month, 1);
			return {
				key,
				from: monthStart(last.year, last.month),
				to: monthEnd(last.year, last.month),
				within: 'im letzten Monat'
			};
		}
		case 'dieses-quartal': {
			const first = Math.floor((month - 1) / 3) * 3 + 1;
			return {
				key,
				from: monthStart(year, first),
				to: monthEnd(year, first + 2),
				within: 'in diesem Quartal'
			};
		}
		case 'letzte-12-monate': {
			const first = monthsBefore(year, month, 11);
			return {
				key,
				from: monthStart(first.year, first.month),
				to: today,
				within: 'in den letzten 12 Monaten'
			};
		}
		case CUSTOM_PERIOD: {
			const from = params.get('von');
			const to = params.get('bis');
			if (isValidDate(from) && isValidDate(to) && from <= to)
				return { key: CUSTOM_PERIOD, from, to, within: 'in diesem Zeitraum' };
			break;
		}
	}
	return yearPeriod(key && /^\d{4}$/.test(key) ? key : String(year));
}

export interface AnalyticsFilters {
	clientId: string | null;
	category: string | null;
	projectId: string | null;
}

/** Hand-edited URLs must not end in an error page: unknown values count as no filter. */
export function parseFilters(params: URLSearchParams): AnalyticsFilters {
	const uuid = (value: string | null) => (value && UUID.test(value) ? value : null);
	const category = params.get('kategorie');
	return {
		clientId: uuid(params.get('kunde')),
		category: category && EXPENSE_CATEGORY_LABELS[category] ? category : null,
		projectId: uuid(params.get('projekt'))
	};
}

export function periodQuery(period: Period): string {
	return period.from && period.to ? `from=${period.from}&to=${period.to}` : '';
}

export function reportPath(period: Period, filters: AnalyticsFilters): string {
	const parts = [
		periodQuery(period),
		filters.clientId && `clientId=${filters.clientId}`,
		filters.category && `category=${filters.category}`,
		filters.projectId && `projectId=${filters.projectId}`
	].filter(Boolean);
	return `/reports/analytics${parts.length ? `?${parts.join('&')}` : ''}`;
}

/** The page's URL with some parameters changed; `null` removes one. */
export function analyticsHref(
	current: URLSearchParams,
	changes: Record<string, string | null>
): string {
	const next = new URLSearchParams(current);
	for (const [key, value] of Object.entries(changes)) {
		if (value === null) next.delete(key);
		else next.set(key, value);
	}
	const query = next.toString();
	return `/analysen${query ? `?${query}` : ''}`;
}

/** Months without a year up to twelve bars, with a year beyond, where names repeat. */
export function bucketLabels(unit: 'month' | 'year', keys: readonly string[]): string[] {
	if (unit === 'year') return [...keys];
	return keys.map((key) => {
		const name = MONTHS[Number(key.slice(5, 7)) - 1] ?? key;
		return keys.length > 12 ? `${name} ${key.slice(2, 4)}` : name;
	});
}
