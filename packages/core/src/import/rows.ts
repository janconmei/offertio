import { z } from 'zod';
import { isIsoDate } from '../shared/dates';
import { parseRappen } from '../shared/money';
import { TimeOfDaySchema } from '../shared/schemas';
import { ExpenseSchema } from '../expenses/expense';
import { minutesBetween } from '../time/project';
import { CreateClientInputSchema } from '../use-cases/clients';
import { CreateExpenseInputSchema } from '../use-cases/expenses';
import { CreateCatalogItemInputSchema } from '../use-cases/master-data';
import { CreateTimeEntryInputSchema } from '../use-cases/time';
import { parseCsv } from './csv';

export const IMPORT_KINDS = ['clients', 'items', 'expenses', 'time'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/** The old app's limit on the number of rows in a file. */
export const MAX_IMPORT_ROWS = 10_000;

/** Column names of the old app's CSV files, matched case-insensitively. */
export const IMPORT_COLUMNS = {
	clients: [
		'type',
		'name',
		'companyName',
		'firstName',
		'lastName',
		'street',
		'streetNumber',
		'additionalLine',
		'postalCode',
		'city',
		'email',
		'phone',
		'website',
		'vatNumber',
		'notes'
	],
	items: ['name', 'description', 'type', 'unit', 'unitPrice', 'vatRate', 'sku', 'isActive'],
	expenses: [
		'date',
		'vendor',
		'description',
		'category',
		'amount',
		'vatAmount',
		'isRecurring',
		'recurrenceInterval'
	],
	time: ['group', 'task', 'start date', 'end date', 'duration', 'notes']
} as const satisfies Record<ImportKind, readonly string[]>;

const REQUIRED_COLUMNS: Record<ImportKind, readonly string[]> = {
	clients: ['type', 'name', 'postalCode', 'city'],
	items: ['name', 'type', 'unit', 'unitPrice', 'vatRate'],
	expenses: ['date', 'vendor', 'description', 'category', 'amount'],
	time: ['group', 'task', 'start date', 'end date']
};

const REQUIRED = 'Pflichtfeld';
const MONEY = 'Betrag in Franken angeben, höchstens zwei Dezimalstellen';
const FLAG = 'Erlaubt: true oder false';

/** What is wrong with a value, per column, when it is not simply missing. */
const MESSAGES: Record<ImportKind, Record<string, string>> = {
	clients: {
		type: 'Erlaubt: company oder individual',
		email: 'Keine gültige E-Mail-Adresse'
	},
	items: {
		type: 'Erlaubt: product oder service',
		unit: 'Erlaubt: piece, hour, day, flat, km, m2, m3, kg',
		unitPrice: MONEY,
		vatRate: 'Erlaubt: 8.1, 3.8, 2.6 oder 0',
		isActive: FLAG
	},
	expenses: {
		date: 'Datum im Format JJJJ-MM-TT angeben',
		category: 'Erlaubt: office, travel, equipment, software, marketing, insurance, tax, other',
		amount: 'Betrag in Franken grösser als 0 angeben, höchstens zwei Dezimalstellen',
		vatAmount: MONEY,
		isRecurring: FLAG,
		recurrenceInterval: 'Erlaubt: weekly, monthly, quarterly, yearly'
	},
	time: {}
};

const FALLBACK_MESSAGE = 'Ungültiger Wert';
const VAT_ABOVE_AMOUNT = 'Darf nicht grösser als der Betrag sein';
const INTERVAL_MISSING = 'Pflichtfeld bei wiederkehrenden Ausgaben';
const DATE_TIME_FORMAT = 'Format JJJJ-MM-TT HH:MM:SS angeben';
const DURATION_INVALID = 'Dauer zwischen 1 Minute und 24 Stunden angeben';

export interface ImportRowError {
	column: string;
	message: string;
}

export interface ImportTarget {
	project: string;
	/** Empty for entries without a task, which only our own time file can name. */
	task: string;
	/** A rate the file gives for a project it creates, in Rappen. */
	hourlyRate?: number;
}

export interface ParsedImportRow {
	/** Line in the file, as a spreadsheet numbers it. */
	row: number;
	label: string;
	errors: ImportRowError[];
	/** Body for the create endpoint; null when the row has errors. */
	input: Record<string, unknown> | null;
	/** Time entries only: where the entry belongs. */
	target: ImportTarget | null;
}

export type ParsedImportFile = { ok: true; rows: ParsedImportRow[] } | { ok: false; error: string };

type Cell = (column: string) => string;
type Parsed = Omit<ParsedImportRow, 'row'>;

const orUndefined = (value: string): string | undefined => (value === '' ? undefined : value);

/** Unknown words are an error here; the old app read them as false without a word. */
function parseFlag(value: string, fallback: boolean): boolean | null {
	const lower = value.toLowerCase();
	if (lower === '') return fallback;
	if (lower === 'true' || lower === '1' || lower === 'yes') return true;
	if (lower === 'false' || lower === '0' || lower === 'no') return false;
	return null;
}

function issuesToErrors(
	kind: ImportKind,
	issues: readonly z.core.$ZodIssue[],
	raw: Record<string, unknown>
): ImportRowError[] {
	const seen = new Set<string>();
	const errors: ImportRowError[] = [];
	for (const issue of issues) {
		const column = String(issue.path[0] ?? '');
		if (seen.has(column)) continue;
		seen.add(column);
		const value = raw[column];
		const missing = value === undefined || value === '';
		errors.push({
			column,
			message: missing ? REQUIRED : (MESSAGES[kind][column] ?? FALLBACK_MESSAGE)
		});
	}
	return errors;
}

/** Keeps the file's column order, which is how a person reads the list. */
function sortByColumns(kind: ImportKind, errors: ImportRowError[]): ImportRowError[] {
	const order: readonly string[] = IMPORT_COLUMNS[kind];
	return [...errors].sort((a, b) => order.indexOf(a.column) - order.indexOf(b.column));
}

function parseClient(cell: Cell): Parsed {
	const addition = cell('additionalLine');
	const notes = [cell('notes'), addition && `Adresszusatz: ${addition}`].filter(Boolean).join('\n');
	const raw = {
		type: cell('type').toLowerCase(),
		name: cell('name'),
		companyName: orUndefined(cell('companyName')),
		firstName: orUndefined(cell('firstName')),
		lastName: orUndefined(cell('lastName')),
		street: orUndefined([cell('street'), cell('streetNumber')].filter(Boolean).join(' ')),
		postalCode: cell('postalCode'),
		city: cell('city'),
		email: orUndefined(cell('email')),
		phone: orUndefined(cell('phone')),
		website: orUndefined(cell('website')),
		vatNumber: orUndefined(cell('vatNumber')),
		notes: orUndefined(notes)
	};
	const label = raw.name;
	const parsed = CreateClientInputSchema.safeParse(raw);
	if (!parsed.success)
		return {
			label,
			errors: issuesToErrors('clients', parsed.error.issues, raw),
			input: null,
			target: null
		};
	return { label, errors: [], input: parsed.data, target: null };
}

function parseItem(cell: Cell): Parsed {
	const price = cell('unitPrice');
	const vat = cell('vatRate');
	const active = parseFlag(cell('isActive'), true);
	const raw = {
		name: cell('name'),
		description: orUndefined(cell('description')),
		type: cell('type').toLowerCase(),
		unit: cell('unit').toLowerCase(),
		unitPrice: price === '' ? undefined : (parseRappen(price) ?? Number.NaN),
		vatRate: vat === '' ? undefined : Number(vat.replace(',', '.')),
		sku: orUndefined(cell('sku')),
		isActive: active ?? undefined
	};
	const label = raw.name;
	const parsed = CreateCatalogItemInputSchema.safeParse(raw);
	const errors = parsed.success ? [] : issuesToErrors('items', parsed.error.issues, raw);
	if (active === null) errors.push({ column: 'isActive', message: FLAG });
	if (!parsed.success || errors.length > 0)
		return { label, errors: sortByColumns('items', errors), input: null, target: null };
	return { label, errors: [], input: parsed.data, target: null };
}

/** Everything ExpenseSchema needs beyond what a CSV row provides. */
const EXPENSE_PLACEHOLDER = {
	id: '00000000-0000-7000-8000-000000000001',
	organisationId: '00000000-0000-7000-8000-000000000002',
	createdAt: '2026-01-01T00:00:00Z',
	updatedAt: '2026-01-01T00:00:00Z',
	deletedAt: null,
	receiptFileId: null,
	projectId: null,
	isPaused: false,
	recurrenceEndDate: null,
	parentExpenseId: null
};

function parseExpense(cell: Cell): Parsed {
	const amount = cell('amount');
	const vat = cell('vatAmount');
	const recurring = parseFlag(cell('isRecurring'), false);
	const raw = {
		date: cell('date'),
		vendor: cell('vendor'),
		description: cell('description'),
		category: cell('category').toLowerCase(),
		amount: amount === '' ? undefined : (parseRappen(amount) ?? Number.NaN),
		vatAmount: vat === '' ? undefined : (parseRappen(vat) ?? Number.NaN),
		isRecurring: recurring ?? false,
		recurrenceInterval: recurring
			? orUndefined(cell('recurrenceInterval').toLowerCase())
			: undefined
	};
	const label = [raw.vendor, raw.description].filter(Boolean).join(' – ');
	const parsed = CreateExpenseInputSchema.safeParse(raw);
	let errors = parsed.success ? [] : issuesToErrors('expenses', parsed.error.issues, raw);
	if (recurring === null) errors.push({ column: 'isRecurring', message: FLAG });
	if (parsed.success && errors.length === 0) {
		// The create use-case runs ExpenseSchema on the finished entity; so does the preview.
		const entity = ExpenseSchema.safeParse({
			...EXPENSE_PLACEHOLDER,
			...parsed.data,
			vatAmount: parsed.data.vatAmount ?? null,
			isRecurring: parsed.data.isRecurring ?? false,
			recurrenceInterval: parsed.data.recurrenceInterval ?? null
		});
		if (!entity.success) {
			errors = entity.error.issues.map((issue) => {
				const column = String(issue.path[0] ?? '');
				return {
					column,
					message:
						column === 'vatAmount'
							? VAT_ABOVE_AMOUNT
							: column === 'recurrenceInterval'
								? INTERVAL_MISSING
								: FALLBACK_MESSAGE
				};
			});
		}
	}
	if (!parsed.success || errors.length > 0)
		return { label, errors: sortByColumns('expenses', errors), input: null, target: null };
	const input: Record<string, unknown> = { ...parsed.data };
	for (const key of Object.keys(input)) if (input[key] === undefined) delete input[key];
	return { label, errors: [], input, target: null };
}

interface DateTimeParts {
	date: string;
	time: string;
	/** Seconds on a timezone-free calendar axis, only good for differences. */
	axis: number;
}

function parseDateTime(value: string): DateTimeParts | null {
	const match = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/.exec(value);
	if (!match) return null;
	const [, date = '', hour = '', minute = '', second = ''] = match;
	const time = `${hour}:${minute}`;
	if (!isIsoDate(date) || !TimeOfDaySchema.safeParse(time).success || Number(second) > 59)
		return null;
	return {
		date,
		time,
		axis:
			Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) /
				1000 +
			Number(hour) * 3600 +
			Number(minute) * 60 +
			Number(second)
	};
}

/** "1h 30m 15s" as the source app writes it; null when nothing can be read. */
function parseDurationSeconds(value: string): number | null {
	const part = (unit: string) => Number(new RegExp(`(\\d+)${unit}`).exec(value)?.[1] ?? 0);
	if (!/\d+[hms]/.test(value)) return null;
	return part('h') * 3600 + part('m') * 60 + part('s');
}

function isSummaryRow(cell: Cell): boolean {
	const group = cell('group');
	return group === '' || group.toLowerCase().startsWith('total');
}

/** Whole minutes of a booking (same rule as the migration); null outside 1 minute to 24 hours. */
function durationMinutesOf(seconds: number | null): number | null {
	if (seconds === null || seconds <= 0) return null;
	const minutes = Math.max(1, Math.round(seconds / 60));
	return minutes > 24 * 60 ? null : minutes;
}

/** Satisfies the schema, which asks for a project; the real id is known at write time. */
const PROJECT_PLACEHOLDER = '00000000-0000-7000-8000-000000000003';

function parseTimeEntry(cell: Cell): Parsed {
	const project = cell('group');
	const task = cell('task');
	const startText = cell('start date');
	const endText = cell('end date');
	const start = parseDateTime(startText);
	const end = parseDateTime(endText);
	const durationText = cell('duration');
	const label = [[project, task].join(' / '), start?.date ?? startText].filter(Boolean).join(', ');

	const errors: ImportRowError[] = [];
	if (!task) errors.push({ column: 'task', message: REQUIRED });
	if (!start)
		errors.push({ column: 'start date', message: startText ? DATE_TIME_FORMAT : REQUIRED });
	if (!end) errors.push({ column: 'end date', message: endText ? DATE_TIME_FORMAT : REQUIRED });
	if (!start || !end) return { label, errors, input: null, target: null };

	const seconds = durationText ? parseDurationSeconds(durationText) : end.axis - start.axis;
	if (errors.length > 0) {
		if (durationMinutesOf(seconds) === null)
			errors.push({ column: 'duration', message: DURATION_INVALID });
		return { label, errors, input: null, target: null };
	}
	const description = orUndefined(cell('notes'));
	return timeEntryRow({
		label,
		seconds,
		start,
		end,
		isBillable: true,
		target: { project, task },
		...(description === undefined ? {} : { description })
	});
}

export interface TimeEntryRowParts {
	label: string;
	seconds: number | null;
	start: { date: string; time: string };
	end: { date: string; time: string };
	description?: string;
	isBillable: boolean;
	/** The source knows only a length of time; never derive clock times for it. */
	durationOnly?: boolean;
	target: ImportTarget;
}

/** The create-endpoint body of one time entry, shared by the CSV and the JSON file. */
export function timeEntryRow(parts: TimeEntryRowParts): Omit<ParsedImportRow, 'row'> {
	const { label, seconds, start, end, description, isBillable, target } = parts;
	const durationMinutes = durationMinutesOf(seconds);
	if (durationMinutes === null) {
		return {
			label,
			errors: [{ column: 'duration', message: DURATION_INVALID }],
			input: null,
			target: null
		};
	}

	// Manual entry derives the minutes from start and end, so those travel together only
	// when they say the same; over midnight or on seconds the duration is what was worked.
	const span = start.date === end.date ? minutesBetween(start.time, end.time) : null;
	const times =
		!parts.durationOnly && span === durationMinutes
			? { startTime: start.time, endTime: end.time }
			: { durationMinutes };
	const body = {
		date: start.date,
		...times,
		...(description === undefined ? {} : { description }),
		isBillable
	};
	const parsed = CreateTimeEntryInputSchema.safeParse({ ...body, projectId: PROJECT_PLACEHOLDER });
	if (!parsed.success) {
		return {
			label,
			errors: issuesToErrors('time', parsed.error.issues, body),
			input: null,
			target: null
		};
	}
	return { label, errors: [], input: body, target };
}

const PARSERS: Record<ImportKind, (cell: Cell) => Parsed> = {
	clients: parseClient,
	items: parseItem,
	expenses: parseExpense,
	time: parseTimeEntry
};

/**
 * Turns a CSV file into create-endpoint bodies, one result per row. Each row runs through
 * the same input schema as manual entry, so what passes here passes there. Money is read
 * from the digits with parseRappen.
 */
export function parseImportFile(kind: ImportKind, text: string): ParsedImportFile {
	const csv = parseCsv(text);
	if (!csv.ok) return csv;
	const index = new Map(csv.headers.map((header, i) => [header.toLowerCase(), i]));
	const missing = REQUIRED_COLUMNS[kind].filter((column) => !index.has(column.toLowerCase()));
	if (missing.length > 0) return { ok: false, error: `Es fehlen Spalten: ${missing.join(', ')}.` };
	if (csv.records.length > MAX_IMPORT_ROWS)
		return { ok: false, error: 'Die Datei hat zu viele Zeilen (höchstens 10’000).' };

	const rows: ParsedImportRow[] = [];
	for (const record of csv.records) {
		const cell: Cell = (column) => {
			const position = index.get(column.toLowerCase());
			return position === undefined ? '' : (record.cells[position] ?? '');
		};
		if (kind === 'time' && isSummaryRow(cell)) continue;
		rows.push({ row: record.line, ...PARSERS[kind](cell) });
	}
	return { ok: true, rows };
}
