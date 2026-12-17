import type { z } from 'zod';

/**
 * Entities are camelCase (core, API); tables are snake_case (docs/datenmodell.md).
 * Only top-level keys are renamed: JSON columns (snapshots, vat_breakdown,
 * delivery_address) keep the core's shape as stored.
 */
/**
 * Column names that the mechanical rule gets wrong. `roundTotalTo5` is the only key
 * with a digit after a capitalised word; `sha256` must stay as it is. The mapper
 * test checks every entity key against information_schema, so a new exception
 * surfaces there before it reaches production.
 */
const SNAKE_EXCEPTIONS: Record<string, string> = { roundTotalTo5: 'round_total_to_5' };

export function snakeKey(key: string): string {
	return SNAKE_EXCEPTIONS[key] ?? key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

export function camelKey(key: string): string {
	return key.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase());
}

export function toRow(entity: Record<string, unknown>): Record<string, unknown> {
	const row: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(entity)) row[snakeKey(key)] = value;
	return row;
}

/** Postgres `time` comes back as HH:MM:SS; the core stores HH:MM. */
function normaliseValue(key: string, value: unknown): unknown {
	if ((key === 'startTime' || key === 'endTime') && typeof value === 'string')
		return value.slice(0, 5);
	return value;
}

export function fromRow<S extends z.ZodType>(schema: S, row: Record<string, unknown>): z.infer<S> {
	const entity: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(row)) {
		const camel = camelKey(key);
		entity[camel] = normaliseValue(camel, value);
	}
	return schema.parse(entity);
}

export function fromRows<S extends z.ZodType>(
	schema: S,
	rows: readonly Record<string, unknown>[]
): z.infer<S>[] {
	return rows.map((row) => fromRow(schema, row));
}
