/**
 * Use-cases return Result instead of throwing for expected business failures
 * (invalid transition, missing IBAN, locked time entry). Thrown errors are bugs.
 */
export type Result<T, E = DomainError> = Ok<T> | Err<E>;

export type Ok<T> = { readonly ok: true; readonly value: T };
export type Err<E> = { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Ok<T> {
	return { ok: true, value };
}

export function err<E>(error: E): Err<E> {
	return { ok: false, error };
}

export function isOk<T, E>(result: Result<T, E>): result is Ok<T> {
	return result.ok;
}

export function isErr<T, E>(result: Result<T, E>): result is Err<E> {
	return !result.ok;
}

/** Unwraps or throws; for tests and places where failure is a programming error. */
export function unwrap<T, E>(result: Result<T, E>): T {
	if (result.ok) return result.value;
	throw new Error(`unwrap() on Err: ${JSON.stringify(result.error)}`);
}

export type DomainErrorCode =
	| 'validation'
	| 'not_found'
	| 'forbidden'
	| 'conflict'
	| 'invalid_transition'
	| 'immutable'
	| 'precondition_failed';

export interface DomainError {
	readonly code: DomainErrorCode;
	readonly message: string;
	/** Machine-readable detail, e.g. field path or the offending state. */
	readonly details?: Record<string, unknown>;
}

export function domainError(
	code: DomainErrorCode,
	message: string,
	details?: Record<string, unknown>
): DomainError {
	return details === undefined ? { code, message } : { code, message, details };
}
