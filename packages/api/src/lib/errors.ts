import type { DomainError, DomainErrorCode } from '@offertio/core';
import { z } from '@hono/zod-openapi';

export const ErrorResponseSchema = z
	.object({
		code: z.string(),
		message: z.string(),
		details: z.record(z.string(), z.unknown()).optional()
	})
	.openapi('Error');

export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

/** Body of a successful delete that returns no entity. */
export const DeletedSchema = z.object({ ok: z.literal(true) }).openapi('Deleted');

/**
 * Errors thrown past the use-cases (adapter failures, bugs). Database codes that
 * mean "the state moved" become 409; everything else is a 500 without details,
 * because Postgres error details can carry row values.
 */
export function thrownToResponse(error: unknown): { body: ErrorResponse; status: 409 | 500 } {
	const pg = (error as { pgError?: { code?: string; message?: string } } | null)?.pgError;
	if (pg?.code === '23505')
		return {
			body: { code: 'conflict', message: 'A record with this key already exists' },
			status: 409
		};
	if (pg?.code === '23514')
		return {
			body: { code: 'conflict', message: 'The change violates a database rule' },
			status: 409
		};
	if (pg?.code === 'P0001' && /finalized/.test(pg.message ?? ''))
		return {
			body: { code: 'immutable', message: 'Finalized documents cannot be changed' },
			status: 409
		};
	return {
		body: { code: 'internal', message: 'Unexpected error' },
		status: 500
	};
}

/** Every status a DomainError can turn into. Routes declare all of them. */
export type DomainHttpStatus = 400 | 403 | 404 | 409 | 422;

const STATUS_BY_CODE: Record<DomainErrorCode, DomainHttpStatus> = {
	validation: 400,
	not_found: 404,
	forbidden: 403,
	conflict: 409,
	invalid_transition: 409,
	immutable: 409,
	precondition_failed: 422
};

export function statusFor(error: DomainError): DomainHttpStatus {
	return STATUS_BY_CODE[error.code];
}

export function toErrorResponse(error: DomainError): ErrorResponse {
	return error.details === undefined
		? { code: error.code, message: error.message }
		: { code: error.code, message: error.message, details: error.details };
}

const errorContent = { content: { 'application/json': { schema: ErrorResponseSchema } } };

/**
 * OpenAPI entries for the failure modes. Every authenticated route spreads
 * `errorResponses` so a use-case Result can be returned without casts.
 */
export const errorResponses = {
	400: { description: 'Invalid input', ...errorContent },
	401: { description: 'Not authenticated', ...errorContent },
	403: { description: 'Not allowed', ...errorContent },
	404: { description: 'Not found', ...errorContent },
	409: { description: 'State conflict (invalid transition, immutable document)', ...errorContent },
	422: { description: 'Precondition failed (missing IBAN, not overdue, no lines)', ...errorContent }
} as const;

type JsonContent<T extends z.ZodType> = {
	description: string;
	content: { 'application/json': { schema: T } };
};

function jsonContent<T extends z.ZodType>(schema: T, description: string): JsonContent<T> {
	return { description, content: { 'application/json': { schema } } };
}

/**
 * Response maps with explicit keys. zod-openapi derives the handler's return type
 * from these keys, and a spread (`...errorResponses`) loses them, so the keys are
 * spelled out once here instead of in every route.
 */
export function okResponses<T extends z.ZodType>(schema: T, description: string) {
	return {
		200: jsonContent(schema, description),
		400: errorResponses[400],
		401: errorResponses[401],
		403: errorResponses[403],
		404: errorResponses[404],
		409: errorResponses[409],
		422: errorResponses[422]
	};
}

export function createdResponses<T extends z.ZodType>(schema: T, description: string) {
	return {
		201: jsonContent(schema, description),
		400: errorResponses[400],
		401: errorResponses[401],
		403: errorResponses[403],
		404: errorResponses[404],
		409: errorResponses[409],
		422: errorResponses[422]
	};
}
