/** The old app's keys, so the choice survives the cutover on the same domain. */
export const RECURRING_EXPANDED_KEY = 'expenses-recurring-expanded';
export const YEAR_STATS_EXPANDED_KEY = 'expenses-year-stats-expanded';

/** Narrower than this, both sections start collapsed until the user opens them. */
export const NARROW_QUERY = '(max-width: 1023px)';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The year of the statistics; anything unusable in the URL means the current year. */
export function parseYearParam(value: string | null, currentYear: number): number {
	if (!value || !/^\d{4}$/.test(value)) return currentYear;
	const year = Number(value);
	return year >= 2000 && year <= currentYear ? year : currentYear;
}

export function expensesHref(params: { monat?: string | null; jahr?: number | null }): string {
	const search = new URLSearchParams();
	if (params.monat) search.set('monat', params.monat);
	if (params.jahr) search.set('jahr', String(params.jahr));
	const query = search.toString();
	return query ? `/ausgaben?${query}` : '/ausgaben';
}

export function readExpanded(storage: Store, key: string, narrow: boolean): boolean {
	try {
		const stored = storage.getItem(key);
		if (stored !== null) return stored === 'true';
	} catch {
		// private mode: fall through to the default
	}
	return !narrow;
}

export function writeExpanded(storage: Store, key: string, expanded: boolean): void {
	try {
		storage.setItem(key, String(expanded));
	} catch {
		// private mode: the choice lasts for this page view only
	}
}
