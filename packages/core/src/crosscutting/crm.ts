import { z } from 'zod';
import { compareIsoDate, type IsoDate } from '../shared/dates';
import { IsoDateSchema, IsoDateTimeSchema, UuidSchema } from '../shared/schemas';
import { EntityBaseSchema } from '../entities/base';

export const ACTIVITY_TYPES = ['system', 'note', 'call', 'meeting'] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
export const ActivityTypeSchema = z.enum(ACTIVITY_TYPES);

/** Timeline per client. `system` rows are written by use-cases, never by the UI. */
export const ActivitySchema = EntityBaseSchema.extend({
	clientId: UuidSchema,
	type: ActivityTypeSchema,
	content: z.string().min(1).max(10_000),
	occurredAt: IsoDateTimeSchema,
	documentId: UuidSchema.nullable(),
	createdBy: UuidSchema.nullable()
});
export type Activity = z.infer<typeof ActivitySchema>;

export const FOLLOW_UP_STATUSES = ['pending', 'done', 'skipped'] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];
export const FollowUpStatusSchema = z.enum(FOLLOW_UP_STATUSES);

export const FollowUpSchema = EntityBaseSchema.extend({
	clientId: UuidSchema,
	dueOn: IsoDateSchema,
	description: z.string().min(1).max(2000),
	status: FollowUpStatusSchema,
	documentId: UuidSchema.nullable()
});
export type FollowUp = z.infer<typeof FollowUpSchema>;

/** Computed, never stored. */
export function isFollowUpOverdue(
	followUp: Pick<FollowUp, 'status' | 'dueOn'>,
	today: IsoDate
): boolean {
	return followUp.status === 'pending' && compareIsoDate(followUp.dueOn, today) < 0;
}
