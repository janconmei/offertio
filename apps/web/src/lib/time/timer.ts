import type { ApiClient } from '$lib/api/client';
import type { RunningTimerView } from '$lib/api/types';

export function elapsedSeconds(startedAt: string, now: number): number {
	return Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
}

export function formatElapsed(seconds: number): string {
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = seconds % 60;
	return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

/** Display value of the running time in Rappen. */
export function liveValue(hourlyRate: number, seconds: number): number {
	return Math.round((hourlyRate * seconds) / 3600);
}

/** Pages that render the timer themselves; the floating bar would only repeat it. */
export function pageShowsTimer(pathname: string): boolean {
	return /^\/zeit(\/projekte\/[^/]+(\/aufgaben\/[^/]+)?)?$/.test(pathname);
}

/** A failed read must not take every page down: the bar is simply not shown. */
export async function readRunningTimer(api: ApiClient): Promise<RunningTimerView> {
	try {
		return await api.get<RunningTimerView>('/timer');
	} catch {
		return { timer: null, project: null, task: null };
	}
}

const NOT_BILLABLE_KEY = 'offertio-timer-not-billable';

type FlagStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * The `timers` table has no billable column, so the choice stays in this browser until
 * the stop request carries it. Holds the id of the one non-billable timer: anything else
 * counts as billable, also a timer started on another device.
 */
export function createTimerBillable(storage: () => FlagStorage) {
	return {
		isBillable(timerId: string): boolean {
			try {
				return storage().getItem(NOT_BILLABLE_KEY) !== timerId;
			} catch {
				return true;
			}
		},
		set(timerId: string, billable: boolean): void {
			try {
				if (billable) storage().removeItem(NOT_BILLABLE_KEY);
				else storage().setItem(NOT_BILLABLE_KEY, timerId);
			} catch {
				// Private mode: the entry is then booked as billable, editable afterwards.
			}
		}
	};
}

export const timerBillable = createTimerBillable(() => localStorage);
