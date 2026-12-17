import { z } from 'zod';
import {
	HexColorSchema,
	IsoDateSchema,
	IsoDateTimeSchema,
	NameSchema,
	NonNegativeRappenSchema,
	TimeOfDaySchema,
	UuidSchema
} from '../shared/schemas';
import { EntityBaseSchema, SoftDeletableSchema } from '../entities/base';

export const ProjectSchema = SoftDeletableSchema.extend({
	clientId: UuidSchema.nullable(),
	name: NameSchema,
	description: z.string().max(10_000).nullable(),
	/** Prefilled from the client, else the organisation. */
	hourlyRate: NonNegativeRappenSchema,
	budgetHours: z.number().positive().max(100_000).nullable(),
	isActive: z.boolean(),
	color: HexColorSchema.nullable()
});
export type Project = z.infer<typeof ProjectSchema>;

export const TaskSchema = SoftDeletableSchema.extend({
	projectId: UuidSchema,
	name: NameSchema,
	description: z.string().max(10_000).nullable(),
	isCompleted: z.boolean()
});
export type Task = z.infer<typeof TaskSchema>;

/** Append-only; corrections are new entries. */
export const TimeEntrySchema = SoftDeletableSchema.extend({
	projectId: UuidSchema,
	taskId: UuidSchema.nullable(),
	memberId: UuidSchema,
	date: IsoDateSchema,
	startTime: TimeOfDaySchema.nullable(),
	endTime: TimeOfDaySchema.nullable(),
	durationMinutes: z
		.number()
		.int()
		.min(1)
		.max(24 * 60),
	description: z.string().max(10_000).nullable(),
	isBillable: z.boolean(),
	/** Set when billed; a linked entry is locked (Invariante 10). */
	documentLineId: UuidSchema.nullable()
});
export type TimeEntry = z.infer<typeof TimeEntrySchema>;

/** One running timer per member; stopping it creates a time entry and deletes the row. */
export const TimerSchema = EntityBaseSchema.extend({
	memberId: UuidSchema,
	projectId: UuidSchema,
	taskId: UuidSchema.nullable(),
	description: z.string().max(10_000).nullable(),
	startedAt: IsoDateTimeSchema
});
export type Timer = z.infer<typeof TimerSchema>;

export function isBilled(entry: Pick<TimeEntry, 'documentLineId'>): boolean {
	return entry.documentLineId !== null;
}

export function isBillableNow(
	entry: Pick<TimeEntry, 'isBillable' | 'documentLineId' | 'deletedAt'>
): boolean {
	return entry.isBillable && entry.documentLineId === null && entry.deletedAt === null;
}

export function minutesBetween(startTime: string, endTime: string): number | null {
	const start = toMinutes(startTime);
	const end = toMinutes(endTime);
	if (start === null || end === null || end <= start) return null;
	return end - start;
}

/** Elapsed whole minutes of a timer, never below 1 once stopped. */
export function timerMinutes(startedAt: Date, stoppedAt: Date): number {
	return Math.max(1, Math.floor((stoppedAt.getTime() - startedAt.getTime()) / 60_000));
}

export function hoursFromMinutes(minutes: number): number {
	return Math.round((minutes / 60) * 100) / 100;
}

function toMinutes(time: string): number | null {
	const match = /^(\d{2}):(\d{2})$/.exec(time);
	if (!match) return null;
	return Number(match[1]) * 60 + Number(match[2]);
}
