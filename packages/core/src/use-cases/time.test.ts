import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import { fixedClock } from '../ports/defaults';
import { seedOrganisation, testClientInput, testScope } from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createClient } from './clients';
import { createPipeline } from './pipelines';
import { createDocument } from './documents/create-document';
import { finalizeDocument } from './documents/finalize-document';
import { addTimeEntriesToDraft, buildTimeLines, deleteDraftDocument } from './documents/bill-time';
import { updateDraftDocument } from './documents/update-draft-document';
import {
	createProject,
	createTask,
	createTimeEntry,
	deleteProject,
	deleteTask,
	deleteTimeEntry,
	listClientTimeEntries,
	continueTimeEntry,
	discardTimer,
	runningTimerView,
	startTimer,
	stopTimer,
	timeYearStatistics,
	updateProject,
	updateTimeEntry,
	updateTimer
} from './time';
import { createExpense, deleteExpense, generateRecurringExpenses, updateExpense } from './expenses';

const scope = testScope();

async function setup() {
	const ctx = testContext({ clock: fixedClock('2026-03-01T10:00:00Z') });
	seedOrganisation(ctx);
	const client = unwrap(
		await createClient(ctx, scope, testClientInput({ defaultHourlyRate: rappen(15000) }))
	);
	const project = unwrap(
		await createProject(ctx, scope, { name: 'Relaunch', clientId: client.id })
	);
	return { ctx, client, project };
}

describe('timeYearStatistics', () => {
	it('covers one calendar year of the organisation, without trashed entries', async () => {
		const { ctx, project } = await setup();
		const record = async (date: string, durationMinutes: number) =>
			unwrap(
				await createTimeEntry(ctx, scope, {
					projectId: project.id,
					date: isoDate(date),
					durationMinutes
				})
			);
		await record('2025-12-31', 60);
		await record('2026-01-01', 60);
		await record('2026-12-31', 30);
		const trashed = await record('2026-06-15', 45);
		unwrap(await deleteTimeEntry(ctx, scope, { entryId: trashed.id }));

		const stats = await timeYearStatistics(ctx, scope, { year: 2026 });

		expect(stats.year).toBe(2026);
		expect(stats.rows).toEqual([
			{ projectId: project.id, month: 1, minutes: 60, value: 15_000, entryCount: 1 },
			{ projectId: project.id, month: 12, minutes: 30, value: 7_500, entryCount: 1 }
		]);
	});
});

describe('listClientTimeEntries()', () => {
	it('returns the live entries of the client only', async () => {
		const { ctx, client, project } = await setup();
		const other = unwrap(await createClient(ctx, scope, testClientInput({ name: 'Andere AG' })));
		const foreign = unwrap(await createProject(ctx, scope, { name: 'Fremd', clientId: other.id }));
		const entry = (projectId: typeof project.id) =>
			createTimeEntry(ctx, scope, {
				projectId,
				date: isoDate('2026-02-01'),
				durationMinutes: 30,
				description: 'Arbeit'
			}).then(unwrap);
		const kept = await entry(project.id);
		const gone = await entry(project.id);
		await entry(foreign.id);
		unwrap(await deleteTimeEntry(ctx, scope, { entryId: gone.id }));

		const found = unwrap(await listClientTimeEntries(ctx, scope, { clientId: client.id }));
		expect(found.map((e) => e.id)).toEqual([kept.id]);
	});

	it('is empty for a client without projects', async () => {
		const { ctx } = await setup();
		const other = unwrap(await createClient(ctx, scope, testClientInput({ name: 'Andere AG' })));
		expect(unwrap(await listClientTimeEntries(ctx, scope, { clientId: other.id }))).toEqual([]);
	});
});

describe('projects and tasks', () => {
	it('takes the hourly rate from the client and cascades the trash', async () => {
		const { ctx, project } = await setup();
		expect(project.hourlyRate).toBe(15000);
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'Konzept' }));
		const entry = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: task.id,
				date: isoDate('2026-03-01'),
				durationMinutes: 90
			})
		);
		unwrap(
			await updateProject(ctx, scope, {
				projectId: project.id,
				isActive: false,
				hourlyRate: rappen(16000)
			})
		);
		const trashed = unwrap(await deleteProject(ctx, scope, { projectId: project.id }));
		expect(trashed.deletedAt).not.toBeNull();
		expect((await ctx.repos.tasks.findById(scope, task.id))?.deletedAt).not.toBeNull();
		expect((await ctx.repos.timeEntries.findById(scope, entry.id))?.deletedAt).not.toBeNull();
	});

	it('refuses tasks from another project and trashes a task with its entries', async () => {
		const { ctx, project } = await setup();
		const other = unwrap(
			await createProject(ctx, scope, { name: 'Anderes', hourlyRate: rappen(100) })
		);
		const task = unwrap(await createTask(ctx, scope, { projectId: other.id, name: 'Fremd' }));
		const wrong = await createTimeEntry(ctx, scope, {
			projectId: project.id,
			taskId: task.id,
			date: isoDate('2026-03-01'),
			durationMinutes: 10
		});
		expect(wrong.ok).toBe(false);
		const entry = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: other.id,
				taskId: task.id,
				date: isoDate('2026-03-01'),
				durationMinutes: 10
			})
		);
		unwrap(await deleteTask(ctx, scope, { taskId: task.id }));
		expect((await ctx.repos.timeEntries.findById(scope, entry.id))?.deletedAt).not.toBeNull();
	});
});

describe('time entries', () => {
	it('derives minutes from start and end and validates consistency', async () => {
		const { ctx, project } = await setup();
		const entry = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				date: isoDate('2026-03-01'),
				startTime: '09:00',
				endTime: '10:30'
			})
		);
		expect(entry.durationMinutes).toBe(90);
		expect(entry.memberId).toBe(scope.memberId);
		expect(
			(
				await createTimeEntry(ctx, scope, {
					projectId: project.id,
					date: isoDate('2026-03-01'),
					startTime: '10:00',
					endTime: '09:00'
				})
			).ok
		).toBe(false);
		expect(
			(
				await createTimeEntry(ctx, scope, {
					projectId: project.id,
					date: isoDate('2026-03-01'),
					startTime: '09:00',
					endTime: '10:00',
					durationMinutes: 30
				})
			).ok
		).toBe(false);
		const updated = unwrap(
			await updateTimeEntry(ctx, scope, {
				entryId: entry.id,
				endTime: '11:00',
				description: 'Workshop'
			})
		);
		expect(updated.durationMinutes).toBe(120);
		expect(
			unwrap(
				await updateTimeEntry(ctx, scope, {
					entryId: entry.id,
					startTime: null,
					endTime: null,
					durationMinutes: 45
				})
			).durationMinutes
		).toBe(45);
	});

	it('locks billed entries, refuses to trash their draft, and frees them with their line', async () => {
		const { ctx, client, project } = await setup();
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'Konzept' }));
		const a = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: task.id,
				date: isoDate('2026-02-10'),
				durationMinutes: 90,
				description: 'Kickoff'
			})
		);
		const b = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				date: isoDate('2026-02-12'),
				durationMinutes: 30
			})
		);
		const pipeline = unwrap(
			await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' })
		);
		const draft = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'invoice', lines: [] })
		);

		const billed = unwrap(
			await addTimeEntriesToDraft(ctx, scope, {
				documentId: draft.document.id,
				entryIds: [a.id, b.id],
				grouping: 'by_task'
			})
		);
		expect(billed.lines.map((l) => [l.name, l.quantity, l.unitPrice, l.lineTotal])).toEqual([
			['Konzept', 1.5, 15000, 22500],
			['Allgemeine Arbeiten', 0.5, 15000, 7500]
		]);
		expect(billed.lines[0]?.description).toBe('Kickoff');
		expect((await ctx.repos.timeEntries.findById(scope, a.id))?.documentLineId).toBe(
			billed.lines[0]?.id
		);
		expect((await updateTimeEntry(ctx, scope, { entryId: a.id, durationMinutes: 10 })).ok).toBe(
			false
		);
		expect((await deleteTimeEntry(ctx, scope, { entryId: a.id })).ok).toBe(false);
		expect(
			(
				await addTimeEntriesToDraft(ctx, scope, {
					documentId: draft.document.id,
					entryIds: [a.id],
					grouping: 'single'
				})
			).ok
		).toBe(false);

		// A trashed draft that came back would bill the hours again while they look open.
		const refused = await deleteDraftDocument(ctx, scope, { documentId: draft.document.id });
		expect(refused.ok).toBe(false);
		if (!refused.ok) expect(refused.error.code).toBe('precondition_failed');
		expect((await ctx.repos.documents.findById(scope, draft.document.id))?.deletedAt).toBeNull();

		unwrap(await updateDraftDocument(ctx, scope, { documentId: draft.document.id, lines: [] }));
		expect((await ctx.repos.timeEntries.findById(scope, a.id))?.documentLineId).toBeNull();
		unwrap(await deleteDraftDocument(ctx, scope, { documentId: draft.document.id }));
		expect(unwrap(await deleteTimeEntry(ctx, scope, { entryId: a.id })).deletedAt).not.toBeNull();
	});

	it('keeps billed entries attached while the draft is edited (Invariante 10)', async () => {
		const { ctx, client, project } = await setup();
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'Konzept' }));
		const entry = (date: string, taskId: string | null = null) =>
			createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: taskId as never,
				date: isoDate(date),
				durationMinutes: 60
			});
		const a = unwrap(await entry('2026-02-10', task.id));
		const b = unwrap(await entry('2026-02-11'));
		const c = unwrap(await entry('2026-02-12'));
		const pipeline = unwrap(
			await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' })
		);
		const draft = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'invoice', lines: [] })
		);
		const billed = unwrap(
			await addTimeEntriesToDraft(ctx, scope, {
				documentId: draft.document.id,
				entryIds: [a.id, b.id],
				grouping: 'by_task'
			})
		);
		const [lineA, lineB] = billed.lines;

		// Editing the draft: rename the first line, add a manual one, drop the second.
		const edited = unwrap(
			await updateDraftDocument(ctx, scope, {
				documentId: draft.document.id,
				lines: [
					{
						id: lineA!.id,
						name: 'Konzeptarbeit',
						quantity: 1,
						unit: 'hour',
						unitPrice: rappen(15000)
					},
					{ name: 'Spesen', quantity: 1, unit: 'flat', unitPrice: rappen(5000) }
				]
			})
		);
		expect(edited.lines[0]?.id).toBe(lineA!.id);
		expect(edited.lines[0]?.createdAt).toBe(lineA!.createdAt);
		expect(edited.lines[1]?.id).not.toBe(lineB!.id);
		expect((await ctx.repos.timeEntries.findById(scope, a.id))?.documentLineId).toBe(lineA!.id);
		expect((await ctx.repos.timeEntries.findById(scope, b.id))?.documentLineId).toBeNull();

		// A second billing batch keeps the first one attached.
		const more = unwrap(
			await addTimeEntriesToDraft(ctx, scope, {
				documentId: draft.document.id,
				entryIds: [c.id],
				grouping: 'single'
			})
		);
		expect(more.lines.map((l) => l.id).slice(0, 1)).toEqual([lineA!.id]);
		expect((await ctx.repos.timeEntries.findById(scope, a.id))?.documentLineId).toBe(lineA!.id);
		expect((await ctx.repos.timeEntries.findById(scope, c.id))?.documentLineId).toBe(
			more.lines[2]?.id
		);

		// Ids of other documents cannot be claimed.
		const other = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: [] })
		);
		const hijack = unwrap(
			await updateDraftDocument(ctx, scope, {
				documentId: other.document.id,
				lines: [{ id: lineA!.id, name: 'Fremd', quantity: 1, unit: 'hour', unitPrice: rappen(1) }]
			})
		);
		expect(hijack.lines[0]?.id).not.toBe(lineA!.id);
		expect((await ctx.repos.timeEntries.findById(scope, a.id))?.documentLineId).toBe(lineA!.id);
	});

	it('groups time lines like the old import', () => {
		const project = {
			id: '00000000-0000-7000-8000-000000000001' as never,
			name: 'Relaunch',
			hourlyRate: rappen(12000)
		};
		const tasks = [{ id: '00000000-0000-7000-8000-000000000002' as never, name: 'Design' }];
		const entry = (
			date: string,
			minutes: number,
			taskId: string | null,
			description: string | null
		) =>
			({
				id: `${date}-${minutes}`,
				date,
				durationMinutes: minutes,
				taskId,
				description,
				projectId: project.id
			}) as never;
		const entries = [
			entry('2026-02-02', 60, tasks[0]!.id, 'Moodboard'),
			entry('2026-02-01', 30, null, null),
			entry('2026-02-02', 15, tasks[0]!.id, null)
		];

		expect(buildTimeLines(entries, project, tasks, 'single').lines).toEqual([
			{
				name: 'Relaunch',
				description: 'Erfasste Zeit: 01.02.2026 - 02.02.2026',
				quantity: 1.75,
				unit: 'hour',
				unitPrice: 12000,
				projectId: project.id
			}
		]);
		expect(
			buildTimeLines(entries, project, tasks, 'by_date', rappen(10000)).lines.map((l) => [
				l.name,
				l.quantity,
				l.unitPrice,
				l.description
			])
		).toEqual([
			['01.02.2026', 0.5, 10000, undefined],
			['02.02.2026', 1.25, 10000, 'Moodboard, Design']
		]);
		const byTask = buildTimeLines(entries, project, tasks, 'by_task');
		expect(byTask.lines.map((l) => l.name)).toEqual(['Allgemeine Arbeiten', 'Design']);
		expect(byTask.entryIdsByLine.map((ids) => ids.length)).toEqual([1, 2]);
	});
});

describe('timer', () => {
	it('books a stopped timer as billable unless told otherwise', async () => {
		const { ctx, project } = await setup();
		unwrap(await startTimer(ctx, scope, { projectId: project.id }));
		expect(unwrap(await stopTimer(ctx, scope)).isBillable).toBe(true);
		unwrap(await startTimer(ctx, scope, { projectId: project.id }));
		expect(unwrap(await stopTimer(ctx, scope, { isBillable: false })).isBillable).toBe(false);
	});

	it('tells the user to stop the running timer before starting another', async () => {
		const { ctx, project } = await setup();
		unwrap(await startTimer(ctx, scope, { projectId: project.id }));
		const second = await startTimer(ctx, scope, { projectId: project.id });
		expect(second.ok).toBe(false);
		if (!second.ok) {
			expect(second.error.code).toBe('conflict');
			expect(second.error.details?.['hint']).toBe('Stoppe zuerst den laufenden Timer.');
		}
	});

	it('edits task and description of the running timer, keeping its start', async () => {
		const { ctx, project } = await setup();
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'Konzept' }));
		const started = unwrap(
			await startTimer(ctx, scope, { projectId: project.id, description: 'Alt' })
		);
		const later = {
			...ctx,
			clock: fixedClock('2026-03-01T10:30:00Z')
		};
		const edited = unwrap(await updateTimer(later, scope, { taskId: task.id, description: 'Neu' }));
		expect(edited.startedAt).toBe(started.startedAt);
		expect(edited.taskId).toBe(task.id);
		expect(edited.description).toBe('Neu');
		expect(edited.updatedAt).toBe('2026-03-01T10:30:00.000Z');
		expect(await ctx.repos.timers.findByMember(scope, scope.memberId)).toEqual(edited);

		const cleared = unwrap(await updateTimer(later, scope, { taskId: null }));
		expect(cleared.taskId).toBeNull();
		expect(cleared.description).toBe('Neu');
	});

	it('refuses a task of another project and editing when nothing runs', async () => {
		const { ctx, project } = await setup();
		expect((await updateTimer(ctx, scope, { description: 'x' })).ok).toBe(false);
		const other = unwrap(
			await createProject(ctx, scope, { name: 'Anderes', hourlyRate: rappen(100) })
		);
		const foreign = unwrap(await createTask(ctx, scope, { projectId: other.id, name: 'Fremd' }));
		unwrap(await startTimer(ctx, scope, { projectId: project.id }));
		expect((await updateTimer(ctx, scope, { taskId: foreign.id })).ok).toBe(false);
	});

	it('continues a past entry as a new timer and leaves the entry alone', async () => {
		const { ctx, project } = await setup();
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'Konzept' }));
		const entry = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: task.id,
				date: isoDate('2026-02-20'),
				durationMinutes: 45,
				description: 'Entwurf'
			})
		);
		const timer = unwrap(await continueTimeEntry(ctx, scope, { entryId: entry.id }));
		expect(timer.projectId).toBe(project.id);
		expect(timer.taskId).toBe(task.id);
		expect(timer.description).toBe('Entwurf');
		expect(timer.startedAt).toBe('2026-03-01T10:00:00.000Z');
		expect(await ctx.repos.timeEntries.findById(scope, entry.id)).toEqual(entry);
		expect((await continueTimeEntry(ctx, scope, { entryId: entry.id })).ok).toBe(false);
	});

	it('does not continue a trashed entry', async () => {
		const { ctx, project } = await setup();
		const entry = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				date: isoDate('2026-02-20'),
				durationMinutes: 45
			})
		);
		unwrap(await deleteTimeEntry(ctx, scope, { entryId: entry.id }));
		const result = await continueTimeEntry(ctx, scope, { entryId: entry.id });
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('not_found');
		expect(await ctx.repos.timers.findByMember(scope, scope.memberId)).toBeNull();
	});

	it('reads the running timer together with its project and task', async () => {
		const { ctx, project } = await setup();
		expect(await runningTimerView(ctx, scope)).toEqual({
			timer: null,
			project: null,
			task: null
		});
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'Konzept' }));
		const timer = unwrap(await startTimer(ctx, scope, { projectId: project.id, taskId: task.id }));
		expect(await runningTimerView(ctx, scope)).toEqual({ timer, project, task });
	});

	it('runs once per member and stops into a time entry', async () => {
		const { ctx, project } = await setup();
		const timer = unwrap(
			await startTimer(ctx, scope, { projectId: project.id, description: 'Call' })
		);
		expect(timer.startedAt).toBe('2026-03-01T10:00:00.000Z');
		expect((await startTimer(ctx, scope, { projectId: project.id })).ok).toBe(false);
		const later = testContext({
			clock: fixedClock('2026-03-01T10:25:40Z'),
			repos: ctx.repos,
			ids: ctx.ids
		});
		const entry = unwrap(await stopTimer(later, scope));
		expect(entry).toMatchObject({
			durationMinutes: 25,
			startTime: '11:00',
			endTime: '11:25',
			description: 'Call',
			date: '2026-03-01'
		});
		expect(await ctx.repos.timers.findByMember(scope, scope.memberId)).toBeNull();
		expect((await stopTimer(later, scope)).ok).toBe(false);
		unwrap(await startTimer(ctx, scope, { projectId: project.id }));
		unwrap(await discardTimer(ctx, scope));
		expect(await ctx.repos.timers.findByMember(scope, scope.memberId)).toBeNull();
	});
});

describe('expenses', () => {
	it('creates, updates and trashes expenses with consistent recurrence fields', async () => {
		const { ctx } = await setup();
		const one = unwrap(
			await createExpense(ctx, scope, {
				category: 'software',
				vendor: 'Adobe',
				description: 'CC',
				amount: rappen(6550),
				vatAmount: rappen(491),
				date: isoDate('2026-02-01')
			})
		);
		expect(one.isRecurring).toBe(false);
		const recurringMissing = await createExpense(ctx, scope, {
			category: 'office',
			vendor: 'Miete',
			description: 'Büro',
			amount: rappen(80000),
			date: isoDate('2026-01-31'),
			isRecurring: true
		});
		expect(recurringMissing.ok).toBe(false);
		const tooMuchVat = await createExpense(ctx, scope, {
			category: 'office',
			vendor: 'X',
			description: 'Y',
			amount: rappen(100),
			vatAmount: rappen(200),
			date: isoDate('2026-01-31')
		});
		expect(tooMuchVat.ok).toBe(false);
		const updated = unwrap(
			await updateExpense(ctx, scope, { expenseId: one.id, amount: rappen(7000), vatAmount: null })
		);
		expect(updated.amount).toBe(7000);
		expect(unwrap(await deleteExpense(ctx, scope, { expenseId: one.id })).deletedAt).not.toBeNull();
	});

	it('generates due copies of recurring templates idempotently and respects pause', async () => {
		const { ctx } = await setup();
		const template = unwrap(
			await createExpense(ctx, scope, {
				category: 'office',
				vendor: 'Miete',
				description: 'Büro',
				amount: rappen(80000),
				date: isoDate('2025-12-31'),
				isRecurring: true,
				recurrenceInterval: 'monthly'
			})
		);
		const first = unwrap(await generateRecurringExpenses(ctx, scope));
		expect(first.map((e) => e.date)).toEqual(['2026-01-31', '2026-02-28']);
		expect(first.every((e) => e.parentExpenseId === template.id && !e.isRecurring)).toBe(true);
		expect(unwrap(await generateRecurringExpenses(ctx, scope))).toEqual([]);
		unwrap(await updateExpense(ctx, scope, { expenseId: template.id, isPaused: true }));
		const later = testContext({
			clock: fixedClock('2026-05-01T10:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids
		});
		expect(unwrap(await generateRecurringExpenses(later, scope))).toEqual([]);
	});
});
