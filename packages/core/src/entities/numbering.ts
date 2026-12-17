import { z } from 'zod';
import { domainError, err, ok, type Result } from '../shared/result';
import { EntityBaseSchema, DocumentTypeSchema, type DocumentType } from './base';

/**
 * One sequence per document type. The pattern knows three tokens:
 * {prefix}, {year} and {n:<width>} (zero-padded counter, width 1 to 9). Example:
 * "{prefix}{year}-{n:3}" with prefix "OFF-" -> "OFF-2026-001".
 * next_value is only ever advanced inside the finalize use-case, under a row lock.
 */
export const NUMBER_PATTERN_DEFAULT = '{prefix}{year}-{n:3}';

export const DEFAULT_NUMBER_PREFIXES: Record<DocumentType, string> = {
	offer: 'OFF-',
	invoice: 'INV-',
	delivery_note: 'DN-',
	credit_note: 'CN-'
};

const TOKEN = /\{(prefix|year|n(?::(\d))?)\}/g;

export function isValidNumberPattern(pattern: string): boolean {
	const tokens = [...pattern.matchAll(TOKEN)].map((m) => m[1] ?? '');
	const counters = tokens.filter((t) => t.startsWith('n'));
	if (counters.length !== 1) return false;
	// Nothing but tokens and literal characters; no stray braces.
	const rest = pattern.replace(TOKEN, '');
	return !rest.includes('{') && !rest.includes('}');
}

export function patternHasYear(pattern: string): boolean {
	return pattern.includes('{year}');
}

export const NumberPatternSchema = z.string().trim().min(3).max(50).refine(isValidNumberPattern, {
	message:
		'Pattern needs exactly one {n} or {n:width} token (width 1 to 9) and may use {prefix} and {year}'
});

export const NumberSequenceSchema = EntityBaseSchema.extend({
	documentType: DocumentTypeSchema,
	prefix: z
		.string()
		.max(20)
		.regex(/^[A-Za-z0-9._-]*$/, 'Prefix: letters, digits, . _ -'),
	pattern: NumberPatternSchema,
	/** Set: the counter restarts per calendar year. Null: continuous. */
	year: z.number().int().min(2000).max(2200).nullable(),
	nextValue: z.number().int().min(1)
}).superRefine((sequence, ctx) => {
	if (sequence.year !== null && !patternHasYear(sequence.pattern)) {
		ctx.addIssue({
			code: 'custom',
			path: ['pattern'],
			message: 'A yearly sequence needs {year} in its pattern, or numbers would repeat'
		});
	}
});
export type NumberSequence = z.infer<typeof NumberSequenceSchema>;

export interface NumberParts {
	prefix: string;
	year: number;
	value: number;
}

export function formatDocumentNumber(pattern: string, parts: NumberParts): string {
	if (!isValidNumberPattern(pattern)) throw new RangeError(`Invalid number pattern: ${pattern}`);
	return pattern.replace(TOKEN, (_match, token: string, width?: string) => {
		if (token === 'prefix') return parts.prefix;
		if (token === 'year') return String(parts.year);
		const pad = width ? Number(width) : 1;
		return String(parts.value).padStart(pad, '0');
	});
}

/**
 * Reads the counter back out of a formatted number, e.g. for migrating
 * next_value = max(existing) + 1. Returns null when the number does not match.
 */
export function parseDocumentNumber(
	pattern: string,
	prefix: string,
	number: string
): { year: number | null; value: number } | null {
	if (!isValidNumberPattern(pattern)) return null;
	let yearIndex = -1;
	let valueIndex = -1;
	let groupCount = 0;
	const source = pattern
		.split(TOKEN_SPLIT)
		.map((piece) => {
			if (piece === '{prefix}') return escapeRegExp(prefix);
			if (piece === '{year}') {
				yearIndex = ++groupCount;
				return '(\\d{4})';
			}
			if (piece.startsWith('{n')) {
				valueIndex = ++groupCount;
				return '(\\d+)';
			}
			return escapeRegExp(piece);
		})
		.join('');
	const match = new RegExp(`^${source}$`).exec(number);
	if (!match) return null;
	return {
		year: yearIndex > 0 ? Number(match[yearIndex]) : null,
		value: Number(match[valueIndex])
	};
}

const TOKEN_SPLIT = /(\{prefix\}|\{year\}|\{n(?::\d)?\})/;

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface Allocation {
	number: string;
	/** The counter value that produced the number. */
	value: number;
	sequence: NumberSequence;
}

/**
 * The number the next finalize produces, and the sequence state after it.
 * Pure: the adapter persists the returned sequence inside the same transaction.
 * A yearly sequence moves forward only (Invariante 2: never reused); a document
 * dated in an earlier year than the sequence is refused.
 */
export function allocateNumber(sequence: NumberSequence, issueYear: number): Result<Allocation> {
	if (sequence.year !== null && !patternHasYear(sequence.pattern)) {
		return err(
			domainError('precondition_failed', 'Yearly sequence without {year} in the pattern', {
				pattern: sequence.pattern
			})
		);
	}
	if (sequence.year !== null && issueYear < sequence.year) {
		return err(
			domainError('precondition_failed', 'Issue year lies before the current sequence year', {
				issueYear,
				sequenceYear: sequence.year
			})
		);
	}
	const resets = sequence.year !== null && issueYear > sequence.year;
	const value = resets ? 1 : sequence.nextValue;
	const number = formatDocumentNumber(sequence.pattern, {
		prefix: sequence.prefix,
		year: issueYear,
		value
	});
	return ok({
		number,
		value,
		sequence: {
			...sequence,
			year: sequence.year === null ? null : issueYear,
			nextValue: value + 1
		}
	});
}
