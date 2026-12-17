import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import type { z } from 'zod';
import {
	ActivitySchema,
	ApiKeySchema,
	CatalogItemSchema,
	ClientSchema,
	ContactPersonSchema,
	DocumentLineSchema,
	DocumentSchema,
	EmailLogSchema,
	ExpenseSchema,
	FollowUpSchema,
	MemberSchema,
	NumberSequenceSchema,
	OrganisationSchema,
	PaymentSchema,
	PipelineSchema,
	ProjectSchema,
	ReminderSchema,
	StoredFileSchema,
	SubscriptionSchema,
	TaskSchema,
	TextTemplateSchema,
	TimeEntrySchema,
	TimerSchema
} from '@offertio/core';
import { camelKey, snakeKey } from '../mappers';
import { createTestDb } from './test-db';

/**
 * Every entity key must map onto a real column and back. A mismatch (like
 * roundTotalTo5 -> round_total_to5) passes every in-memory test and fails only
 * against PostgREST, so this is checked against the migrated schema itself.
 */
const TABLES: Record<string, z.ZodType> = {
	organisations: OrganisationSchema,
	members: MemberSchema,
	number_sequences: NumberSequenceSchema,
	text_templates: TextTemplateSchema,
	files: StoredFileSchema,
	clients: ClientSchema,
	contact_persons: ContactPersonSchema,
	catalog_items: CatalogItemSchema,
	projects: ProjectSchema,
	tasks: TaskSchema,
	pipelines: PipelineSchema,
	documents: DocumentSchema,
	document_lines: DocumentLineSchema,
	payments: PaymentSchema,
	reminders: ReminderSchema,
	time_entries: TimeEntrySchema,
	timers: TimerSchema,
	expenses: ExpenseSchema,
	email_log: EmailLogSchema,
	activities: ActivitySchema,
	follow_ups: FollowUpSchema,
	api_keys: ApiKeySchema,
	subscriptions: SubscriptionSchema
};

/** Top-level keys of an object schema, through unions, pipes and wrappers. */
function keysOf(schema: unknown): Set<string> {
	const def = (schema as { _zod: { def: Record<string, unknown> } })._zod.def;
	switch (def.type) {
		case 'object':
			return new Set(Object.keys(def.shape as object));
		case 'union':
			return new Set((def.options as unknown[]).flatMap((o) => [...keysOf(o)]));
		case 'pipe':
			return keysOf(def.in);
		case 'optional':
		case 'nullable':
		case 'default':
		case 'readonly':
			return keysOf(def.innerType);
		default:
			throw new Error(`unsupported schema type ${String(def.type)}`);
	}
}

let db: PGlite;

describe('entity keys against v2 columns', () => {
	beforeAll(async () => {
		db = await createTestDb();
	}, 60_000);
	afterAll(async () => {
		await db.close();
	});

	for (const [table, schema] of Object.entries(TABLES)) {
		it(`maps every key of ${table} to a column and back`, async () => {
			const result = await db.query<{ column_name: string }>(
				`select column_name from information_schema.columns where table_schema = 'v2' and table_name = $1`,
				[table]
			);
			const columns = new Set(result.rows.map((r) => r.column_name));
			expect(columns.size).toBeGreaterThan(0);
			const keys = keysOf(schema);
			const missingColumns = [...keys].map(snakeKey).filter((c) => !columns.has(c));
			const missingKeys = [...columns].map(camelKey).filter((k) => !keys.has(k));
			expect({ missingColumns, missingKeys }).toEqual({ missingColumns: [], missingKeys: [] });
			for (const key of keys) expect(camelKey(snakeKey(key))).toBe(key);
		});
	}
});
