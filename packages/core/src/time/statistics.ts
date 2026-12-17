import { z } from 'zod';
import { UuidSchema } from '../shared/schemas';
import type { Project, TimeEntry } from './project';

export const YearStatisticsRowSchema = z.object({
	projectId: UuidSchema,
	month: z.number().int().min(1).max(12),
	minutes: z.number().int().nonnegative(),
	/** Billable minutes at the project rate, in Rappen. */
	value: z.number().int().nonnegative(),
	entryCount: z.number().int().positive()
});
export type YearStatisticsRow = z.infer<typeof YearStatisticsRowSchema>;

export const TimeYearStatisticsSchema = z.object({
	year: z.number().int(),
	/** One row per project and month with time; the sums stay whole Rappen under any filter. */
	rows: z.array(YearStatisticsRowSchema)
});
export type TimeYearStatistics = z.infer<typeof TimeYearStatisticsSchema>;

interface Bucket {
	minutes: number;
	billableMinutes: number;
	entryCount: number;
}

/** Rows ordered by project (in the order given) and month. */
export function yearStatisticsRows(
	entries: readonly Pick<TimeEntry, 'projectId' | 'date' | 'durationMinutes' | 'isBillable'>[],
	projects: readonly Pick<Project, 'id' | 'hourlyRate'>[]
): YearStatisticsRow[] {
	const buckets = new Map<string, Map<number, Bucket>>();
	for (const project of projects) buckets.set(project.id, new Map());

	for (const entry of entries) {
		const months = buckets.get(entry.projectId);
		if (!months) continue;
		const month = Number(entry.date.slice(5, 7));
		const bucket = months.get(month) ?? { minutes: 0, billableMinutes: 0, entryCount: 0 };
		bucket.minutes += entry.durationMinutes;
		if (entry.isBillable) bucket.billableMinutes += entry.durationMinutes;
		bucket.entryCount += 1;
		months.set(month, bucket);
	}

	return projects.flatMap((project) =>
		[...(buckets.get(project.id) ?? new Map<number, Bucket>())]
			.sort(([a], [b]) => a - b)
			.map(([month, bucket]) => ({
				projectId: project.id,
				month,
				minutes: bucket.minutes,
				value: Math.round((bucket.billableMinutes * project.hourlyRate) / 60),
				entryCount: bucket.entryCount
			}))
	);
}
