import { describe, expect, it } from 'vitest';
import { unwrap } from '../shared/result';
import { rappen } from '../shared/money';
import { isoDate } from '../shared/dates';
import { seedOrganisation, testClientInput, testScope } from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createClient } from './clients';
import { createExpense } from './expenses';
import { createCatalogItem } from './master-data';
import { createProject, createTask, createTimeEntry } from './time';
import { exportTimeFile } from './data-export';
import { PreviewImportInputSchema, previewImport } from './import-preview';

describe('previewImport into one project', () => {
	const header = 'Group,Task,Start Date,End Date,Duration,Notes';
	const line = (group: string, task: string, day: string) =>
		`${group},${task},${day} 09:00:00,${day} 10:00:00,1h 0m 0s,`;

	async function withProject() {
		const ctx = setup();
		const project = unwrap(await createProject(ctx, scope, { name: 'Website' }));
		return { ctx, project };
	}

	it('books every row into the chosen project, whatever the file calls it', async () => {
		const { ctx, project } = await withProject();
		const preview = unwrap(
			await previewImport(ctx, scope, {
				kind: 'time',
				projectId: project.id,
				csv: [header, line('Export', 'Konzept', '2026-03-02')].join('\n')
			})
		);
		expect(preview.fileError).toBeNull();
		expect(preview.rows[0]?.status).toBe('ok');
		expect(preview.rows[0]?.target).toEqual({
			project: 'Website',
			task: 'Konzept',
			projectId: project.id,
			taskId: null
		});
	});

	it('reuses existing tasks and skips entries that are already there', async () => {
		const { ctx, project } = await withProject();
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'konzept' }));
		unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: task.id,
				date: isoDate('2026-03-02'),
				startTime: '09:00',
				endTime: '10:00'
			})
		);
		const preview = unwrap(
			await previewImport(ctx, scope, {
				kind: 'time',
				projectId: project.id,
				csv: [
					header,
					line('Export', 'Konzept', '2026-03-02'),
					line('Export', 'Konzept', '2026-03-03')
				].join('\n')
			})
		);
		expect(preview.rows.map((r) => r.status)).toEqual(['duplicate', 'ok']);
		expect(preview.rows[1]?.target?.taskId).toBe(task.id);
	});

	it('refuses a file with several projects instead of mixing them into one', async () => {
		const { ctx, project } = await withProject();
		const preview = unwrap(
			await previewImport(ctx, scope, {
				kind: 'time',
				projectId: project.id,
				csv: [header, line('Eins', 'A', '2026-03-02'), line('Zwei', 'B', '2026-03-02')].join('\n')
			})
		);
		expect(preview.fileError).toMatch(/mehrere Projekte/);
		expect(preview.rows).toEqual([]);
	});

	it('answers not found for a project of nobody or in the trash', async () => {
		const { ctx } = await withProject();
		const result = await previewImport(ctx, scope, {
			kind: 'time',
			projectId: '00000000-0000-7000-8000-00000000aaaa' as never,
			csv: [header, line('X', 'A', '2026-03-02')].join('\n')
		});
		expect(result.ok).toBe(false);
	});

	it('accepts a project only for time rows', () => {
		const input = {
			kind: 'clients',
			csv: 'a',
			projectId: '00000000-0000-7000-8000-00000000aaaa'
		};
		expect(PreviewImportInputSchema.safeParse(input).success).toBe(false);
	});
});

const scope = testScope();

function setup() {
	const ctx = testContext();
	seedOrganisation(ctx);
	return ctx;
}

const clientHeader = 'type,name,postalCode,city';

describe('previewImport', () => {
	it('counts rows and sets each row status without writing anything', async () => {
		const ctx = setup();
		const result = unwrap(
			await previewImport(ctx, scope, {
				kind: 'clients',
				csv: `${clientHeader}\ncompany,Neu AG,3000,Bern\nfirma,,,\n`
			})
		);
		expect(result.rowCount).toBe(2);
		expect(result.fileError).toBeNull();
		expect(result.rows.map((r) => r.status)).toEqual(['ok', 'error']);
		expect(result.rows[0]?.input).toMatchObject({ name: 'Neu AG' });
		expect(await ctx.repos.clients.list(scope)).toEqual([]);
	});

	it('returns a file problem as a result, not as a failure', async () => {
		const result = unwrap(await previewImport(setup(), scope, { kind: 'items', csv: 'name\nX\n' }));
		expect(result.fileError).toContain('unit');
		expect(result.rows).toEqual([]);
	});

	it('marks clients that already exist, by name and ignoring case', async () => {
		const ctx = setup();
		unwrap(await createClient(ctx, scope, testClientInput({ name: 'Muster AG' })));
		const result = unwrap(
			await previewImport(ctx, scope, {
				kind: 'clients',
				csv: `${clientHeader}\ncompany,muster ag,3000,Bern\ncompany,Neu AG,3000,Bern\n`
			})
		);
		expect(result.rows.map((r) => r.status)).toEqual(['duplicate', 'ok']);
	});

	it('matches catalog items by name, including inactive ones', async () => {
		const ctx = setup();
		unwrap(
			await createCatalogItem(ctx, scope, {
				name: 'Alt',
				type: 'service',
				unit: 'hour',
				unitPrice: rappen(100),
				vatRate: 8.1,
				isActive: false
			})
		);
		const result = unwrap(
			await previewImport(ctx, scope, {
				kind: 'items',
				csv: 'name,type,unit,unitPrice,vatRate\nALT,service,hour,1,8.1\n'
			})
		);
		expect(result.rows[0]?.status).toBe('duplicate');
	});

	it('matches expenses by date, vendor and description', async () => {
		const ctx = setup();
		unwrap(
			await createExpense(ctx, scope, {
				date: isoDate('2026-02-01'),
				vendor: 'SBB',
				description: 'Billett',
				category: 'travel',
				amount: rappen(500)
			})
		);
		const result = unwrap(
			await previewImport(ctx, scope, {
				kind: 'expenses',
				csv: 'date,vendor,description,category,amount\n2026-02-01,sbb,BILLETT,travel,9\n2026-02-02,SBB,Billett,travel,5\n'
			})
		);
		expect(result.rows.map((r) => r.status)).toEqual(['duplicate', 'ok']);
	});

	it('resolves known projects and tasks and recognises a repeated import', async () => {
		const ctx = setup();
		const project = unwrap(await createProject(ctx, scope, { name: 'Website' }));
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'Konzept' }));
		unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: task.id,
				date: isoDate('2026-02-21'),
				startTime: '09:00',
				endTime: '10:00'
			})
		);
		const header = 'Group,Task,Start Date,End Date,Duration,Notes';
		const result = unwrap(
			await previewImport(ctx, scope, {
				kind: 'time',
				csv:
					`${header}\n` +
					'website,konzept,2026-02-21 09:00:00,2026-02-21 10:00:00,,\n' +
					'Website,Design,2026-02-21 11:00:00,2026-02-21 12:00:00,,\n' +
					'Shop,Konzept,2026-02-21 09:00:00,2026-02-21 10:00:00,,\n'
			})
		);
		expect(result.rows.map((r) => r.status)).toEqual(['duplicate', 'ok', 'ok']);
		expect(result.rows[1]?.target).toEqual({
			project: 'Website',
			task: 'Design',
			projectId: project.id,
			taskId: null
		});
		expect(result.rows[2]?.target).toEqual({
			project: 'Shop',
			task: 'Konzept',
			projectId: null,
			taskId: null
		});
	});

	it('treats a row repeated inside the file as already there', async () => {
		const result = unwrap(
			await previewImport(setup(), scope, {
				kind: 'clients',
				csv: `${clientHeader}\ncompany,Neu AG,3000,Bern\ncompany,neu ag,3000,Bern\n`
			})
		);
		expect(result.rows.map((r) => r.status)).toEqual(['ok', 'duplicate']);
	});

	it('only sees the data of its own organisation', async () => {
		const ctx = setup();
		unwrap(await createClient(ctx, scope, testClientInput({ name: 'Muster AG' })));
		const foreign = { ...scope, organisationId: '00000000-0000-7000-8000-0000000000f1' as never };
		const result = unwrap(
			await previewImport(ctx, foreign, {
				kind: 'clients',
				csv: `${clientHeader}\ncompany,Muster AG,3000,Bern\n`
			})
		);
		expect(result.rows[0]?.status).toBe('ok');
	});

	it('reads a JSON time file and finds entries that are already there', async () => {
		const ctx = setup();
		const project = unwrap(await createProject(ctx, scope, { name: 'Website' }));
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'Konzept' }));
		unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: task.id,
				date: isoDate('2026-02-21'),
				startTime: '09:00',
				endTime: '10:00'
			})
		);
		const start = Date.UTC(2026, 1, 21, 8);
		const result = unwrap(
			await previewImport(ctx, scope, {
				kind: 'time',
				csv: JSON.stringify({
					groups: { g: { title: 'Website' } },
					tasks: {
						t: {
							title: 'Konzept',
							records: [
								{ start, end: start + 3_600_000 },
								{ start: start + 7_200_000, end: start + 10_800_000 }
							]
						}
					},
					nodes: [{ id: 't', parent: 'g' }]
				})
			})
		);
		expect(result.fileError).toBeNull();
		expect(result.rows.map((r) => r.status)).toEqual(['duplicate', 'ok']);
		expect(result.rows[1]?.target).toMatchObject({ projectId: project.id, taskId: task.id });
	});

	it('recognises its own export of entries without a task', async () => {
		const ctx = setup();
		const project = unwrap(await createProject(ctx, scope, { name: 'Website' }));
		unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				date: isoDate('2026-02-21'),
				startTime: '09:00',
				endTime: '10:00'
			})
		);
		unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				date: isoDate('2026-02-22'),
				durationMinutes: 45
			})
		);
		const file = unwrap(await exportTimeFile(ctx, scope, {}));
		const result = unwrap(
			await previewImport(ctx, scope, { kind: 'time', csv: JSON.stringify(file) })
		);
		expect(result.rows.map((r) => r.status)).toEqual(['duplicate', 'duplicate']);
		expect(result.rows[0]?.target).toMatchObject({ task: '', taskId: null });
	});

	it('reads JSON only for time entries', async () => {
		const result = unwrap(await previewImport(setup(), scope, { kind: 'items', csv: '{"a":1}' }));
		expect(result.fileError).not.toBeNull();
	});
});
