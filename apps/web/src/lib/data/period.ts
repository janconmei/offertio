export type PeriodSelection =
	{ mode: 'all' } | { mode: 'year'; year: string } | { mode: 'custom'; from: string; to: string };

export interface Period {
	from: string;
	to: string;
	label: string;
	fileSuffix: string;
}

const swissDate = (iso: string) => iso.split('-').reverse().join('.');

/** The date range an export asks the API for; null while a custom range is unusable. */
export function resolvePeriod(selection: PeriodSelection): Period | null {
	if (selection.mode === 'all') {
		return { from: '2000-01-01', to: '2100-12-31', label: 'alle Jahre', fileSuffix: 'alle' };
	}
	if (selection.mode === 'year') {
		const { year } = selection;
		return { from: `${year}-01-01`, to: `${year}-12-31`, label: year, fileSuffix: year };
	}
	const { from, to } = selection;
	if (!from || !to || from > to) return null;
	return {
		from,
		to,
		label: `${swissDate(from)} bis ${swissDate(to)}`,
		fileSuffix: `${from}_${to}`
	};
}
