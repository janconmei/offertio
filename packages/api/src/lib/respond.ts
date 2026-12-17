import type { DomainError, Result } from '@offertio/core';
import type { Context, TypedResponse } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { JSONParsed } from 'hono/utils/types';
import { statusFor, toErrorResponse, type DomainHttpStatus, type ErrorResponse } from './errors';

/** Same shape hono's `c.json()` returns, so zod-openapi can match it against the route. */
export type JsonResponse<T, S extends ContentfulStatusCode> = Response &
	TypedResponse<JSONParsed<T>, S, 'json'>;

/** One member per possible error status, so the union lines up with the route's keys. */
export type ErrorJsonResponse = {
	[S in DomainHttpStatus]: JsonResponse<ErrorResponse, S>;
}[DomainHttpStatus];

/**
 * Turns a use-case Result into a JSON response: the value with `okStatus`, or the
 * DomainError mapped to its HTTP status. Routes built with okResponses() or
 * createdResponses() declare exactly these statuses.
 */
export function respond<T, S extends 200 | 201>(
	c: Context,
	result: Result<T>,
	okStatus: S
): JsonResponse<T, S> | ErrorJsonResponse {
	if (result.ok) {
		return c.json(result.value as never, okStatus) as JsonResponse<T, S>;
	}
	return c.json(toErrorResponse(result.error), statusFor(result.error)) as ErrorJsonResponse;
}

/** For early exits where only an error can be returned (the success type stays out of the union). */
export function fail(c: Context, error: DomainError): ErrorJsonResponse {
	return c.json(toErrorResponse(error), statusFor(error)) as ErrorJsonResponse;
}
