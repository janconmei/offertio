import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv';

describe('parseCsv', () => {
	it('reads comma separated text', () => {
		const result = parseCsv('name,city\nMuster AG,Bern\n');
		expect(result).toEqual({
			ok: true,
			headers: ['name', 'city'],
			records: [{ line: 2, cells: ['Muster AG', 'Bern'] }]
		});
	});

	it('detects the semicolons Excel writes in de-CH and ignores the BOM', () => {
		const result = parseCsv('﻿name;city\r\nMuster, AG;Bern\r\n');
		expect(result).toMatchObject({
			headers: ['name', 'city'],
			records: [{ line: 2, cells: ['Muster, AG', 'Bern'] }]
		});
	});

	it('handles quotes, escaped quotes and line breaks inside a field', () => {
		const result = parseCsv('name,notes\n"Muster ""Bau"" AG","Zeile 1\nZeile 2"\nBeta,x\n');
		expect(result).toMatchObject({
			records: [
				{ line: 2, cells: ['Muster "Bau" AG', 'Zeile 1\nZeile 2'] },
				{ line: 4, cells: ['Beta', 'x'] }
			]
		});
	});

	it('keeps a quote inside an unquoted field as a character', () => {
		expect(parseCsv('name\n15" Monitor\n')).toMatchObject({
			records: [{ cells: ['15" Monitor'] }]
		});
	});

	it('numbers records by their line in the file, skipping blank lines', () => {
		expect(parseCsv('name\n\nAlpha\n ,\nBeta')).toMatchObject({
			records: [
				{ line: 3, cells: ['Alpha'] },
				{ line: 5, cells: ['Beta'] }
			]
		});
	});

	it('undoes the apostrophe of our own export formula guard, and only that', () => {
		expect(parseCsv("a,b,c\n'+41 44 123,'=SUM(1),'normal\n")).toMatchObject({
			records: [{ cells: ['+41 44 123', '=SUM(1)', "'normal"] }]
		});
	});

	it('reports an unterminated quote', () => {
		expect(parseCsv('name\n"Muster')).toEqual({
			ok: false,
			error: 'Ein Anführungszeichen wird nicht geschlossen.'
		});
	});

	it('reports an empty file', () => {
		expect(parseCsv('\n \n')).toEqual({ ok: false, error: 'Die Datei enthält keine Daten.' });
	});
});
