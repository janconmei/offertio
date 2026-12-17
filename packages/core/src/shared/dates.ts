import type { Brand } from './brand';

/** Calendar date without time, as 'YYYY-MM-DD'. Document dates, due dates, booking dates. */
export type IsoDate = string & Brand<'IsoDate'>;

/** Instant in time as an ISO 8601 string with offset or Z. Audit timestamps. */
export type IsoDateTime = string & Brand<'IsoDateTime'>;

export const SWISS_TIME_ZONE = 'Europe/Zurich';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function isIsoDate(value: unknown): value is IsoDate {
	if (typeof value !== 'string') return false;
	const match = ISO_DATE_PATTERN.exec(value);
	if (!match) return false;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
	);
}

export function isoDate(value: string): IsoDate {
	if (!isIsoDate(value)) throw new TypeError(`Not a calendar date (YYYY-MM-DD): ${value}`);
	return value;
}

export function isoDateParts(date: IsoDate): { year: number; month: number; day: number } {
	return {
		year: Number(date.slice(0, 4)),
		month: Number(date.slice(5, 7)),
		day: Number(date.slice(8, 10))
	};
}

export function isoDateFromParts(year: number, month: number, day: number): IsoDate {
	const value = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
	return isoDate(value);
}

function toUtcMs(date: IsoDate): number {
	const { year, month, day } = isoDateParts(date);
	return Date.UTC(year, month - 1, day);
}

function fromUtcMs(ms: number): IsoDate {
	const d = new Date(ms);
	return isoDateFromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addDays(date: IsoDate, days: number): IsoDate {
	return fromUtcMs(toUtcMs(date) + days * MS_PER_DAY);
}

/** Negative when a < b, zero when equal, positive when a > b. */
export function compareIsoDate(a: IsoDate, b: IsoDate): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** Whole days from `from` to `to`; negative when `to` lies before `from`. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
	return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
}

export function isoDateYear(date: IsoDate): number {
	return isoDateParts(date).year;
}

/** The calendar day in Switzerland for a given instant. */
export function isoDateInZurich(instant: Date): IsoDate {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: SWISS_TIME_ZONE,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(instant);
	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
	return isoDate(`${get('year')}-${get('month')}-${get('day')}`);
}

/** Date and HH:MM on a clock in Switzerland at the given instant. */
export function zurichWallClock(instant: Date): { date: IsoDate; time: string } {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: SWISS_TIME_ZONE,
		hourCycle: 'h23',
		hour: '2-digit',
		minute: '2-digit'
	}).formatToParts(instant);
	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
	return { date: isoDateInZurich(instant), time: `${get('hour')}:${get('minute')}` };
}

/** The instant a Swiss clock shows `time` on `date`. */
export function zurichInstant(date: IsoDate, time: string): Date {
	const { year, month, day } = isoDateParts(date);
	const [hour = 0, minute = 0] = time.split(':').map(Number);
	const wanted = Date.UTC(year, month - 1, day, hour, minute);
	// Reading the guess back gives the offset of that moment; winter or summer differ by an hour.
	const guess = new Date(wanted);
	const shown = zurichWallClock(guess);
	const [shownHour = 0, shownMinute = 0] = shown.time.split(':').map(Number);
	const { year: y, month: m, day: d } = isoDateParts(shown.date);
	return new Date(wanted - (Date.UTC(y, m - 1, d, shownHour, shownMinute) - wanted));
}

const ISO_DATE_TIME_PATTERN =
	/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Same strictness as IsoDateTimeSchema: date, time and an offset or Z. */
export function isIsoDateTime(value: unknown): value is IsoDateTime {
	return (
		typeof value === 'string' &&
		ISO_DATE_TIME_PATTERN.test(value) &&
		!Number.isNaN(Date.parse(value))
	);
}

export function isoDateTime(value: string): IsoDateTime {
	if (!isIsoDateTime(value)) throw new TypeError(`Not an ISO timestamp with offset: ${value}`);
	return value;
}

export function toIsoDateTime(instant: Date): IsoDateTime {
	return instant.toISOString() as IsoDateTime;
}
