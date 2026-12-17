/** One data line of a CSV file; `line` is where it starts, as a spreadsheet numbers it. */
export interface CsvRecord {
	line: number;
	cells: string[];
}

export type CsvResult =
	{ ok: true; headers: string[]; records: CsvRecord[] } | { ok: false; error: string };

/** The apostrophe our export puts before a leading formula character. */
const EXPORT_GUARD = /^'[=+\-@|%\t\r]/;

function delimiterOf(text: string): ',' | ';' {
	const end = text.search(/[\r\n]/);
	const header = end === -1 ? text : text.slice(0, end);
	const count = (char: string) => header.split(char).length - 1;
	return count(';') > count(',') ? ';' : ',';
}

/**
 * Reads the semicolon files Excel writes in de-CH as well as the comma files of the
 * old app. Only a quote at the start of a field opens a quoted field, so `15" Monitor`
 * stays as written.
 */
export function parseCsv(input: string): CsvResult {
	const text = input.replace(/^﻿/, '');
	const delimiter = delimiterOf(text);
	const lines: CsvRecord[] = [];
	let cells: string[] = [];
	let field = '';
	let quoted = false;
	let fieldWasQuoted = false;
	let line = 1;
	let recordLine = 1;

	const endField = () => {
		const value = field.trim();
		cells.push(EXPORT_GUARD.test(value) ? value.slice(1) : value);
		field = '';
		fieldWasQuoted = false;
	};
	const endRecord = () => {
		endField();
		if (cells.some((cell) => cell !== '')) lines.push({ line: recordLine, cells });
		cells = [];
	};

	for (let i = 0; i < text.length; i++) {
		const char = text[i] as string;
		if (quoted) {
			if (char === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (char === '"') {
				quoted = false;
			} else {
				if (char === '\n') line++;
				field += char;
			}
			continue;
		}
		if (char === '"' && field.trim() === '' && !fieldWasQuoted) {
			field = '';
			quoted = true;
			fieldWasQuoted = true;
		} else if (char === delimiter) {
			endField();
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && text[i + 1] === '\n') i++;
			endRecord();
			line++;
			recordLine = line;
		} else {
			field += char;
		}
	}
	if (quoted) return { ok: false, error: 'Ein Anführungszeichen wird nicht geschlossen.' };
	endRecord();

	const [header, ...records] = lines;
	if (!header) return { ok: false, error: 'Die Datei enthält keine Daten.' };
	return { ok: true, headers: header.cells, records };
}
