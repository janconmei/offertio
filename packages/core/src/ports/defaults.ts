import { isoDateInZurich, type IsoDate } from '../shared/dates';
import { uuidV7 } from '../shared/ids';
import type { Clock, IdGenerator } from './index';

export const systemClock: Clock = {
	now: () => new Date(),
	today: () => isoDateInZurich(new Date())
};

export const uuidV7Generator: IdGenerator = {
	next: () => uuidV7()
};

/** Deterministic clock for tests and replays. */
export function fixedClock(instant: Date | string): Clock {
	const date = typeof instant === 'string' ? new Date(instant) : instant;
	return {
		now: () => new Date(date.getTime()),
		today: (): IsoDate => isoDateInZurich(date)
	};
}
