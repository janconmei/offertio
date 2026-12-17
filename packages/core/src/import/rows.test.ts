import { describe, expect, it } from 'vitest';
import { IMPORT_COLUMNS, parseImportFile } from './rows';

const file = (kind: Parameters<typeof parseImportFile>[0], text: string) =>
	parseImportFile(kind, text);

function rows(kind: Parameters<typeof parseImportFile>[0], text: string) {
	const result = file(kind, text);
	if (!result.ok) throw new Error(result.error);
	return result.rows;
}

const columns = (errors: { column: string }[]) => errors.map((e) => e.column);

describe('file level checks', () => {
	it('names the required columns that are missing', () => {
		const result = file('clients', 'name,city\nMuster,Bern\n');
		expect(result).toEqual({
			ok: false,
			error: 'Es fehlen Spalten: type, postalCode.'
		});
	});

	it('matches column names case-insensitively', () => {
		expect(rows('clients', 'TYPE,NAME,POSTALCODE,CITY\ncompany,Muster,3000,Bern\n')).toHaveLength(
			1
		);
	});

	it('refuses more rows than the old app allowed', () => {
		const lines = Array.from({ length: 10_001 }, (_, i) => `company,K${i},3000,Bern`);
		expect(file('clients', `type,name,postalCode,city\n${lines.join('\n')}`)).toEqual({
			ok: false,
			error: 'Die Datei hat zu viele Zeilen (höchstens 10’000).'
		});
	});

	it('documents the old columns for every kind', () => {
		expect(IMPORT_COLUMNS.clients).toContain('streetNumber');
		expect(IMPORT_COLUMNS.items).toContain('unitPrice');
		expect(IMPORT_COLUMNS.expenses).toContain('recurrenceInterval');
		expect(IMPORT_COLUMNS.time).toContain('start date');
	});
});

describe('clients', () => {
	const header =
		'type,name,companyName,firstName,lastName,street,streetNumber,additionalLine,postalCode,city,email,phone,website,vatNumber,notes';

	it('maps the columns of the old example file onto the create input', () => {
		const [row] = rows(
			'clients',
			`${header}\ncompany,Muster AG,Muster AG,,,Bahnhofstrasse,10,,8001,Zürich,info@muster.example,+41 44 123 45 67,https://muster.example,CHE-123.456.789,Premiumkunde\n`
		);
		expect(row).toMatchObject({
			row: 2,
			label: 'Muster AG',
			errors: [],
			input: {
				type: 'company',
				name: 'Muster AG',
				companyName: 'Muster AG',
				street: 'Bahnhofstrasse 10',
				postalCode: '8001',
				city: 'Zürich',
				email: 'info@muster.example',
				phone: '+41 44 123 45 67',
				website: 'https://muster.example',
				vatNumber: 'CHE-123.456.789',
				notes: 'Premiumkunde',
				country: 'CH'
			}
		});
	});

	it('keeps the address addition, which v2 has no column for, in the notes', () => {
		const [row] = rows(
			'clients',
			`${header}\nindividual,Max Muster,,Max,Muster,Hauptstrasse,5,c/o Meier,4051,Basel,,,,,Privat\n`
		);
		expect(row?.input).toMatchObject({ notes: 'Privat\nAdresszusatz: c/o Meier' });
	});

	it('applies the same rules as manual entry, with German messages', () => {
		const [row] = rows('clients', `${header}\nfirma,,,,,,,,,,keine-mail,,,,\n`);
		expect(row?.input).toBeNull();
		expect(columns(row?.errors ?? [])).toEqual(['type', 'name', 'postalCode', 'city', 'email']);
		expect(row?.errors[0]?.message).toBe('Erlaubt: company oder individual');
		expect(row?.errors[1]?.message).toBe('Pflichtfeld');
	});

	it('does not require the street, like manual entry', () => {
		expect(rows('clients', `${header}\ncompany,Muster,,,,,,,3000,Bern,,,,,\n`)[0]?.errors).toEqual(
			[]
		);
	});

	it('leaves formula-like text to the export guard and keeps a phone number intact', () => {
		const [row] = rows('clients', `${header}\ncompany,=Muster,,,,,,,3000,Bern,,+41 1,,,\n`);
		expect(row?.input).toMatchObject({ name: '=Muster', phone: '+41 1' });
	});
});

describe('catalog items', () => {
	const header = 'name,description,type,unit,unitPrice,vatRate,sku,isActive';

	it('parses the price to Rappen and defaults to active', () => {
		const [row] = rows('items', `${header}\nBürostuhl,Ergonomisch,product,piece,299.90,8.1,S-1,\n`);
		expect(row?.input).toEqual({
			name: 'Bürostuhl',
			description: 'Ergonomisch',
			type: 'product',
			unit: 'piece',
			unitPrice: 29990,
			vatRate: 8.1,
			sku: 'S-1',
			isActive: true
		});
	});

	it('reads the flags and the decimal comma of the VAT rate', () => {
		const [row] = rows('items', `${header}\nX,,service,hour,150,"2,6",,false\n`);
		expect(row?.input).toMatchObject({ vatRate: 2.6, isActive: false, unitPrice: 15000 });
	});

	it('refuses prices it cannot read exactly and rates that do not exist', () => {
		const [row] = rows('items', `${header}\nX,,dienst,stunde,1.005,7.7,,vielleicht\n`);
		expect(columns(row?.errors ?? [])).toEqual([
			'type',
			'unit',
			'unitPrice',
			'vatRate',
			'isActive'
		]);
		expect(row?.errors.find((e) => e.column === 'unitPrice')?.message).toBe(
			'Betrag in Franken angeben, höchstens zwei Dezimalstellen'
		);
	});
});

describe('expenses', () => {
	const header = 'date,vendor,description,category,amount,vatAmount,isRecurring,recurrenceInterval';

	it('maps an expense and leaves the VAT empty when not given', () => {
		const [row] = rows('expenses', `${header}\n2026-02-01,SBB,Zugtickets,travel,85.00,,false,\n`);
		expect(row?.input).toEqual({
			date: '2026-02-01',
			vendor: 'SBB',
			description: 'Zugtickets',
			category: 'travel',
			amount: 8500,
			isRecurring: false
		});
		expect(row?.label).toBe('SBB – Zugtickets');
	});

	it('keeps a recurring expense with its interval', () => {
		const [row] = rows(
			'expenses',
			`${header}\n2026-01-20,Telco,Abo,software,59.90,4.67,true,monthly\n`
		);
		expect(row?.input).toMatchObject({
			isRecurring: true,
			recurrenceInterval: 'monthly',
			vatAmount: 467
		});
	});

	it('applies the rules the create use-case would apply later', () => {
		const recurring = rows('expenses', `${header}\n2026-01-20,T,A,software,10,,true,\n`)[0];
		expect(columns(recurring?.errors ?? [])).toEqual(['recurrenceInterval']);
		const vat = rows('expenses', `${header}\n2026-01-20,T,A,software,10,11,false,\n`)[0];
		expect(columns(vat?.errors ?? [])).toEqual(['vatAmount']);
		expect(vat?.errors[0]?.message).toBe('Darf nicht grösser als der Betrag sein');
	});

	it('refuses impossible dates, zero amounts and unknown flags', () => {
		const [row] = rows('expenses', `${header}\n2026-02-30,T,A,essen,0,x,vielleicht,\n`);
		expect(columns(row?.errors ?? [])).toEqual([
			'date',
			'category',
			'amount',
			'vatAmount',
			'isRecurring'
		]);
	});
});

describe('time tracking', () => {
	const header = 'Group,Task,Start Date,End Date,Duration,Notes';

	it('groups an entry under project and task with its times', () => {
		const [row] = rows(
			'time',
			`${header}\nWebsite,Konzept,2026-02-21 09:00:00,2026-02-21 10:30:00,1h 30m 0s,Workshop\n`
		);
		expect(row).toMatchObject({
			row: 2,
			label: 'Website / Konzept, 2026-02-21',
			errors: [],
			target: { project: 'Website', task: 'Konzept' },
			input: {
				date: '2026-02-21',
				startTime: '09:00',
				endTime: '10:30',
				description: 'Workshop',
				isBillable: true
			}
		});
		expect(row?.input).not.toHaveProperty('durationMinutes');
	});

	it('derives the duration from the dates when the column is empty', () => {
		const [row] = rows('time', `${header}\nW,K,2026-02-21 09:00:00,2026-02-21 09:45:00,,\n`);
		expect(row?.input).toMatchObject({ startTime: '09:00', endTime: '09:45' });
	});

	it('books a span over midnight by its duration alone', () => {
		const [row] = rows(
			'time',
			`${header}\nW,K,2026-02-21 23:30:00,2026-02-22 00:30:00,1h 0m 0s,\n`
		);
		expect(row?.input).toMatchObject({ date: '2026-02-21', durationMinutes: 60 });
		expect(row?.input).not.toHaveProperty('startTime');
	});

	it('rounds to whole minutes like the migration, never below one', () => {
		const short = rows(
			'time',
			`${header}\nW,K,2026-02-21 09:00:10,2026-02-21 09:00:40,0h 0m 30s,\n`
		);
		expect(short[0]?.input).toMatchObject({ durationMinutes: 1 });
		const seconds = rows(
			'time',
			`${header}\nW,K,2026-02-21 09:00:40,2026-02-21 09:45:10,0h 44m 30s,\n`
		);
		expect(seconds[0]?.input).toMatchObject({ startTime: '09:00', endTime: '09:45' });
	});

	it('uses the duration when it disagrees with the span, as the old app did', () => {
		const [row] = rows(
			'time',
			`${header}\nW,K,2026-02-21 09:00:00,2026-02-21 12:00:00,2h 0m 0s,\n`
		);
		expect(row?.input).toMatchObject({ durationMinutes: 120 });
		expect(row?.input).not.toHaveProperty('startTime');
	});

	it('skips the summary lines of the source app', () => {
		expect(
			rows(
				'time',
				`${header}\nW,K,2026-02-21 09:00:00,2026-02-21 10:00:00,,\nTotal,,,,1h 0m 0s,\n,,,,,x\n`
			)
		).toHaveLength(1);
	});

	it('reports unreadable rows per column', () => {
		const [row] = rows('time', `${header}\nW,,21.02.2026,2026-02-21 10:00:00,,\n`);
		expect(columns(row?.errors ?? [])).toEqual(['task', 'start date']);
		const zero = rows('time', `${header}\nW,K,2026-02-21 10:00:00,2026-02-21 10:00:00,0h,\n`);
		expect(columns(zero[0]?.errors ?? [])).toEqual(['duration']);
		const long = rows(
			'time',
			`${header}\nW,K,2026-02-21 10:00:00,2026-02-23 10:00:00,48h 0m 0s,\n`
		);
		expect(columns(long[0]?.errors ?? [])).toEqual(['duration']);
	});
});
