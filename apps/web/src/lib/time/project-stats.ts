import type { Project, Task, TimeEntry } from '$lib/api/types';

export interface ProjectStats {
	totalMinutes: number;
	/** All recorded time at the project rate, in Rappen, as on the project list. */
	value: number;
	activeDays: number;
	avgMinutesPerDay: number;
	openTasks: number;
	/** Rounded percent of the budget used; null without a budget. */
	budgetPercent: number | null;
	minutesByTask: Record<string, number>;
}

export function projectStats(
	project: Pick<Project, 'hourlyRate' | 'budgetHours'>,
	tasks: Task[],
	entries: TimeEntry[]
): ProjectStats {
	const totalMinutes = entries.reduce((sum, e) => sum + e.durationMinutes, 0);
	const activeDays = new Set(entries.map((e) => e.date)).size;
	const minutesByTask: Record<string, number> = {};
	for (const entry of entries) {
		if (entry.taskId)
			minutesByTask[entry.taskId] = (minutesByTask[entry.taskId] ?? 0) + entry.durationMinutes;
	}
	return {
		totalMinutes,
		value: Math.round((totalMinutes * project.hourlyRate) / 60),
		activeDays,
		avgMinutesPerDay: activeDays > 0 ? Math.round(totalMinutes / activeDays) : 0,
		openTasks: tasks.filter((t) => !t.isCompleted).length,
		budgetPercent: project.budgetHours
			? Math.round((totalMinutes / (project.budgetHours * 60)) * 100)
			: null,
		minutesByTask
	};
}

/** The latest days with recorded time, oldest first, labelled for the bar chart. */
export function minutesPerDay(
	entries: TimeEntry[],
	limit = 14
): { labels: string[]; minutes: number[] } {
	const byDay = new Map<string, number>();
	for (const entry of entries) {
		byDay.set(entry.date, (byDay.get(entry.date) ?? 0) + entry.durationMinutes);
	}
	const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-limit);
	return {
		labels: days.map(([day]) => {
			const [, month, date] = day.split('-');
			return `${Number(date)}.${Number(month)}`;
		}),
		minutes: days.map(([, minutes]) => minutes)
	};
}
