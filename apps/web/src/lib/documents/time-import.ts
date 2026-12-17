interface ImportableEntry {
	date: string;
	durationMinutes: number;
	isBillable: boolean;
	documentLineId: string | null;
}

/** What can still be billed, oldest first, within an optional date range (both ends included). */
export function openEntries<T extends ImportableEntry>(
	entries: readonly T[],
	range: { from?: string; to?: string }
): T[] {
	return entries
		.filter(
			(e) =>
				e.isBillable &&
				e.documentLineId === null &&
				(!range.from || e.date >= range.from) &&
				(!range.to || e.date <= range.to)
		)
		.sort((a, b) => a.date.localeCompare(b.date));
}

/** Rappen for this much time at this hourly rate. An estimate: the lines round per group. */
export function timeValue(minutes: number, hourlyRate: number): number {
	return Math.round((minutes * hourlyRate) / 60);
}

export interface BudgetUsage {
	usedMinutes: number;
	budgetHours: number;
	percent: number;
	level: 'ok' | 'warning' | 'danger';
}

/** All time recorded on the project against its budget, as in the old import dialog. */
export function budgetUsage(
	budgetHours: number | null,
	entries: readonly ImportableEntry[]
): BudgetUsage | null {
	if (budgetHours === null || budgetHours <= 0) return null;
	const usedMinutes = entries.reduce((sum, e) => sum + e.durationMinutes, 0);
	const percent = (usedMinutes / 60 / budgetHours) * 100;
	return {
		usedMinutes,
		budgetHours,
		percent: Math.round(percent),
		level: percent > 90 ? 'danger' : percent > 75 ? 'warning' : 'ok'
	};
}
