import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from '../shared/schemas';
import { EntityBaseSchema } from '../entities/base';

/** Plaintext key is shown once; only the hash and a display prefix are stored. */
export const ApiKeySchema = EntityBaseSchema.extend({
	memberId: UuidSchema,
	name: z.string().trim().min(1).max(100),
	keyHash: z.string().regex(/^[0-9a-f]{64}$/),
	prefix: z.string().min(4).max(16),
	scopes: z.array(z.string().min(1).max(50)),
	lastUsedAt: IsoDateTimeSchema.nullable(),
	revokedAt: IsoDateTimeSchema.nullable()
});
export type ApiKey = z.infer<typeof ApiKeySchema>;

export const SUBSCRIPTION_TIERS = ['free', 'pro'] as const;
export type SubscriptionTier = (typeof SUBSCRIPTION_TIERS)[number];
export const SubscriptionTierSchema = z.enum(SUBSCRIPTION_TIERS);

export const SUBSCRIPTION_STATUSES = ['active', 'trialing', 'past_due', 'canceled'] as const;
export const SubscriptionStatusSchema = z.enum(SUBSCRIPTION_STATUSES);

/** Limits are checked by the core against this row; Stripe fields arrive after the cutover. */
export const SubscriptionSchema = EntityBaseSchema.extend({
	tier: SubscriptionTierSchema,
	status: SubscriptionStatusSchema,
	stripeCustomerId: z.string().max(100).nullable(),
	stripeSubscriptionId: z.string().max(100).nullable(),
	currentPeriodEnd: IsoDateTimeSchema.nullable()
});
export type Subscription = z.infer<typeof SubscriptionSchema>;

export function isApiKeyActive(key: Pick<ApiKey, 'revokedAt'>): boolean {
	return key.revokedAt === null;
}
