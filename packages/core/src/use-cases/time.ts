import { z } from 'zod';
import { isoDate, toIsoDateTime } from '../shared/dates';
import type { Uuid } from '../shared/ids';
import { domainError, err, ok, type Result } from '../shared/result';
import {
	HexColorSchema,
	IsoDateSchema,
	NameSchema,
	NonNegativeRappenSchema,
	TimeOfDaySchema,
	UuidSchema
} from '../shared/schemas';
import {
	isBilled,
	minutesBetween,
	timerMinutes,
	type Project,
	type Task,
	type TimeEntry,
	type Timer
} from '../time/project';
import { yearStatisticsRows, type TimeYearStatistics } from '../time/statistics';
import type { Scope, UseCaseContext } from '../ports';
import { stripUndefined } from './master-data';
import { touch } from './shared';

// ---------------------------------------------------------------- projects

export const CreateProjectInputSchema = z.object({
	name: NameSchema,
	clientId: UuidSchema.nullable().optional(),
	description: z.string().max(10_000).nullable().optional(),
	/** Defaults to the client's rate, else the organisation has none: 0. */
	hourlyRate: NonNegativeRappenSchema.optional(),
	budgetHours: z.number().positive().max(100_000).nullable().optional(),
	color: HexColorSchema.nullable().optional()
});
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

export const UpdateProjectInputSchema = CreateProjectInputSchema.partial().extend({
	projectId: UuidSchema,
	isActive: z.boolean().optional()
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectInputSchema>;

async function loadProject(
	ctx: UseCaseContext,
	scope: Scope,
	projectId: Uuid
): Promise<Result<Project>> {
	const project = await ctx.repos.projects.findById(scope, projectId);
	if (!project || project.deletedAt !== null)
		return err(domainError('not_found', 'Project not found', { projectId }));
	return ok(project);
}

export async function createProject(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreateProjectInput
): Promise<Result<Project>> {
	let hourlyRate = input.hourlyRate ?? null;
	if (input.clientId) {
		const client = await ctx.repos.clients.findById(scope, input.clientId);
		if (!client || client.deletedAt !== null)
			return err(domainError('not_found', 'Client not found', { clientId: input.clientId }));
		hourlyRate ??= client.defaultHourlyRate;
	}
	const now = toIsoDateTime(ctx.clock.now());
	const project: Project = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
		clientId: input.clientId ?? null,
		name: input.name,
		description: input.description ?? null,
		hourlyRate: hourlyRate ?? (0 as Project['hourlyRate']),
		budgetHours: input.budgetHours ?? null,
		isActive: true,
		color: input.color ?? null
	};
	await ctx.repos.projects.insert(scope, project);
	return ok(project);
}

export async function updateProject(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateProjectInput
): Promise<Result<Project>> {
	const loaded = await loadProject(ctx, scope, input.projectId);
	if (!loaded.ok) return loaded;
	const { projectId, ...patch } = input;
	void projectId;
	const stamped = touch(ctx, { ...loaded.value, ...stripUndefined(patch) });
	await ctx.repos.projects.update(scope, stamped);
	return ok(stamped);
}

/** Trash cascades to tasks and time entries, like the old app; billed entries stay linked. */
export async function deleteProject(
	ctx: UseCaseContext,
	scope: Scope,
	input: { projectId: Uuid }
): Promise<Result<Project>> {
	const loaded = await loadProject(ctx, scope, input.projectId);
	if (!loaded.ok) return loaded;
	const deletedAt = toIsoDateTime(ctx.clock.now());
	for (const task of await ctx.repos.tasks.listByProject(scope, loaded.value.id)) {
		await ctx.repos.tasks.update(scope, touch(ctx, { ...task, deletedAt }));
	}
	for (const entry of await ctx.repos.timeEntries.listByProject(scope, loaded.value.id)) {
		await ctx.repos.timeEntries.update(scope, touch(ctx, { ...entry, deletedAt }));
	}
	const stamped = touch(ctx, { ...loaded.value, deletedAt });
	await ctx.repos.projects.update(scope, stamped);
	return ok(stamped);
}

// ---------------------------------------------------------------- tasks

export const CreateTaskInputSchema = z.object({
	projectId: UuidSchema,
	name: NameSchema,
	description: z.string().max(10_000).nullable().optional()
});
export type CreateTaskInput = z.infer<typeof CreateTaskInputSchema>;

export const UpdateTaskInputSchema = z.object({
	taskId: UuidSchema,
	name: NameSchema.optional(),
	description: z.string().max(10_000).nullable().optional(),
	isCompleted: z.boolean().optional()
});
export type UpdateTaskInput = z.infer<typeof UpdateTaskInputSchema>;

export async function createTask(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreateTaskInput
): Promise<Result<Task>> {
	const project = await loadProject(ctx, scope, input.projectId);
	if (!project.ok) return project;
	const now = toIsoDateTime(ctx.clock.now());
	const task: Task = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
		projectId: input.projectId,
		name: input.name,
		description: input.description ?? null,
		isCompleted: false
	};
	await ctx.repos.tasks.insert(scope, task);
	return ok(task);
}

export async function updateTask(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateTaskInput
): Promise<Result<Task>> {
	const task = await ctx.repos.tasks.findById(scope, input.taskId);
	if (!task || task.deletedAt !== null) return err(domainError('not_found', 'Task not found'));
	const { taskId, ...patch } = input;
	void taskId;
	const stamped = touch(ctx, { ...task, ...stripUndefined(patch) });
	await ctx.repos.tasks.update(scope, stamped);
	return ok(stamped);
}

export async function deleteTask(
	ctx: UseCaseContext,
	scope: Scope,
	input: { taskId: Uuid }
): Promise<Result<Task>> {
	const task = await ctx.repos.tasks.findById(scope, input.taskId);
	if (!task || task.deletedAt !== null) return err(domainError('not_found', 'Task not found'));
	const deletedAt = toIsoDateTime(ctx.clock.now());
	for (const entry of await ctx.repos.timeEntries.listByTask(scope, task.id)) {
		await ctx.repos.timeEntries.update(scope, touch(ctx, { ...entry, deletedAt }));
	}
	const stamped = touch(ctx, { ...task, deletedAt });
	await ctx.repos.tasks.update(scope, stamped);
	return ok(stamped);
}

// ---------------------------------------------------------------- time entries

export const CreateTimeEntryInputSchema = z
	.object({
		projectId: UuidSchema,
		taskId: UuidSchema.nullable().optional(),
		date: IsoDateSchema,
		startTime: TimeOfDaySchema.nullable().optional(),
		endTime: TimeOfDaySchema.nullable().optional(),
		/** Required without start and end; derived otherwise. */
		durationMinutes: z.number().int().min(1).max(1440).optional(),
		description: z.string().max(10_000).nullable().optional(),
		isBillable: z.boolean().optional()
	})
	.refine((v) => v.durationMinutes !== undefined || (v.startTime && v.endTime), {
		message: 'Either durationMinutes or startTime and endTime are required',
		path: ['durationMinutes']
	});
export type CreateTimeEntryInput = z.infer<typeof CreateTimeEntryInputSchema>;

export const UpdateTimeEntryInputSchema = z.object({
	entryId: UuidSchema,
	taskId: UuidSchema.nullable().optional(),
	date: IsoDateSchema.optional(),
	startTime: TimeOfDaySchema.nullable().optional(),
	endTime: TimeOfDaySchema.nullable().optional(),
	durationMinutes: z.number().int().min(1).max(1440).optional(),
	description: z.string().max(10_000).nullable().optional(),
	isBillable: z.boolean().optional()
});
export type UpdateTimeEntryInput = z.infer<typeof UpdateTimeEntryInputSchema>;

function resolveMinutes(
	startTime: string | null,
	endTime: string | null,
	durationMinutes: number | undefined
): Result<number> {
	if (startTime && endTime) {
		const minutes = minutesBetween(startTime, endTime);
		if (minutes === null)
			return err(
				domainError('validation', 'End time must be after start time', { field: 'endTime' })
			);
		if (durationMinutes !== undefined && durationMinutes !== minutes) {
			return err(
				domainError('validation', 'Duration does not match start and end time', {
					field: 'durationMinutes'
				})
			);
		}
		return ok(minutes);
	}
	if (durationMinutes === undefined)
		return err(domainError('validation', 'Duration is required', { field: 'durationMinutes' }));
	return ok(durationMinutes);
}

async function checkTask(
	ctx: UseCaseContext,
	scope: Scope,
	projectId: Uuid,
	taskId: Uuid | null
): Promise<Result<void>> {
	if (!taskId) return ok(undefined);
	const task = await ctx.repos.tasks.findById(scope, taskId);
	if (!task || task.deletedAt !== null || task.projectId !== projectId) {
		return err(domainError('validation', 'Task does not belong to the project', { taskId }));
	}
	return ok(undefined);
}

export async function createTimeEntry(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreateTimeEntryInput
): Promise<Result<TimeEntry>> {
	const project = await loadProject(ctx, scope, input.projectId);
	if (!project.ok) return project;
	const task = await checkTask(ctx, scope, input.projectId, input.taskId ?? null);
	if (!task.ok) return task;
	const minutes = resolveMinutes(
		input.startTime ?? null,
		input.endTime ?? null,
		input.durationMinutes
	);
	if (!minutes.ok) return minutes;

	const now = toIsoDateTime(ctx.clock.now());
	const entry: TimeEntry = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
		projectId: input.projectId,
		taskId: input.taskId ?? null,
		memberId: scope.memberId,
		date: input.date,
		startTime: input.startTime ?? null,
		endTime: input.endTime ?? null,
		durationMinutes: minutes.value,
		description: input.description ?? null,
		isBillable: input.isBillable ?? true,
		documentLineId: null
	};
	await ctx.repos.timeEntries.insert(scope, entry);
	return ok(entry);
}

async function loadEditableEntry(
	ctx: UseCaseContext,
	scope: Scope,
	entryId: Uuid
): Promise<Result<TimeEntry>> {
	const entry = await ctx.repos.timeEntries.findById(scope, entryId);
	if (!entry || entry.deletedAt !== null)
		return err(domainError('not_found', 'Time entry not found', { entryId }));
	// Invariante 10: once billed, an entry is locked.
	if (isBilled(entry))
		return err(domainError('immutable', 'Billed time entries cannot be changed', { entryId }));
	return ok(entry);
}

export async function updateTimeEntry(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateTimeEntryInput
): Promise<Result<TimeEntry>> {
	const loaded = await loadEditableEntry(ctx, scope, input.entryId);
	if (!loaded.ok) return loaded;
	const entry = loaded.value;
	const taskId = input.taskId === undefined ? entry.taskId : input.taskId;
	const task = await checkTask(ctx, scope, entry.projectId, taskId);
	if (!task.ok) return task;
	const startTime = input.startTime === undefined ? entry.startTime : input.startTime;
	const endTime = input.endTime === undefined ? entry.endTime : input.endTime;
	const minutes = resolveMinutes(
		startTime,
		endTime,
		input.durationMinutes ?? (startTime && endTime ? undefined : entry.durationMinutes)
	);
	if (!minutes.ok) return minutes;
	const stamped = touch(ctx, {
		...entry,
		taskId,
		date: input.date ?? entry.date,
		startTime,
		endTime,
		durationMinutes: minutes.value,
		description: input.description === undefined ? entry.description : input.description,
		isBillable: input.isBillable ?? entry.isBillable
	});
	await ctx.repos.timeEntries.update(scope, stamped);
	return ok(stamped);
}

export async function deleteTimeEntry(
	ctx: UseCaseContext,
	scope: Scope,
	input: { entryId: Uuid }
): Promise<Result<TimeEntry>> {
	const loaded = await loadEditableEntry(ctx, scope, input.entryId);
	if (!loaded.ok) return loaded;
	const stamped = touch(ctx, { ...loaded.value, deletedAt: toIsoDateTime(ctx.clock.now()) });
	await ctx.repos.timeEntries.update(scope, stamped);
	return ok(stamped);
}

// ---------------------------------------------------------------- timer

export const StartTimerInputSchema = z.object({
	projectId: UuidSchema,
	taskId: UuidSchema.nullable().optional(),
	description: z.string().max(10_000).nullable().optional()
});
export type StartTimerInput = z.infer<typeof StartTimerInputSchema>;

/** One running timer per member; starting a second one is refused, not silently replaced. */
export async function startTimer(
	ctx: UseCaseContext,
	scope: Scope,
	input: StartTimerInput
): Promise<Result<Timer>> {
	const running = await ctx.repos.timers.findByMember(scope, scope.memberId);
	if (running)
		return err(
			domainError('conflict', 'A timer is already running', {
				timerId: running.id,
				hint: 'Stoppe zuerst den laufenden Timer.'
			})
		);
	const project = await loadProject(ctx, scope, input.projectId);
	if (!project.ok) return project;
	const task = await checkTask(ctx, scope, input.projectId, input.taskId ?? null);
	if (!task.ok) return task;
	const now = toIsoDateTime(ctx.clock.now());
	const timer: Timer = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		memberId: scope.memberId,
		projectId: input.projectId,
		taskId: input.taskId ?? null,
		description: input.description ?? null,
		startedAt: now
	};
	await ctx.repos.timers.insert(scope, timer);
	return ok(timer);
}

export const UpdateTimerInputSchema = z.object({
	taskId: UuidSchema.nullable().optional(),
	description: z.string().max(10_000).nullable().optional()
});
export type UpdateTimerInput = z.infer<typeof UpdateTimerInputSchema>;

/** The start time stays: the elapsed time of a running timer is not up for editing. */
export async function updateTimer(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateTimerInput
): Promise<Result<Timer>> {
	const timer = await ctx.repos.timers.findByMember(scope, scope.memberId);
	if (!timer) return err(domainError('not_found', 'No timer is running'));
	const taskId = input.taskId === undefined ? timer.taskId : input.taskId;
	const task = await checkTask(ctx, scope, timer.projectId, taskId);
	if (!task.ok) return task;
	const stamped = touch(ctx, {
		...timer,
		taskId,
		description: input.description === undefined ? timer.description : input.description
	});
	await ctx.repos.timers.update(scope, stamped);
	return ok(stamped);
}

/**
 * Starts a new timer with the entry's project, task and description. The entry itself
 * stays as it is: the time worked now becomes its own entry on today's date, because
 * the timer row cannot carry a link back to the entry (and a merged entry could no
 * longer satisfy "duration matches start and end").
 */
export async function continueTimeEntry(
	ctx: UseCaseContext,
	scope: Scope,
	input: { entryId: Uuid }
): Promise<Result<Timer>> {
	const entry = await ctx.repos.timeEntries.findById(scope, input.entryId);
	if (!entry || entry.deletedAt !== null)
		return err(domainError('not_found', 'Time entry not found', { entryId: input.entryId }));
	return startTimer(ctx, scope, {
		projectId: entry.projectId,
		taskId: entry.taskId,
		description: entry.description
	});
}

export interface RunningTimerView {
	timer: Timer | null;
	project: Project | null;
	task: Task | null;
}

/** The caller's running timer with what the UI shows next to it, in one read. */
export async function runningTimerView(
	ctx: UseCaseContext,
	scope: Scope
): Promise<RunningTimerView> {
	const timer = await ctx.repos.timers.findByMember(scope, scope.memberId);
	if (!timer) return { timer: null, project: null, task: null };
	const [project, task] = await Promise.all([
		ctx.repos.projects.findById(scope, timer.projectId),
		timer.taskId ? ctx.repos.tasks.findById(scope, timer.taskId) : Promise.resolve(null)
	]);
	return { timer, project, task };
}

/** Recorded time and value of a calendar year; one read per table, nothing stored. */
export async function timeYearStatistics(
	ctx: UseCaseContext,
	scope: Scope,
	input: { year: number }
): Promise<TimeYearStatistics> {
	const [entries, projects] = await Promise.all([
		ctx.repos.timeEntries.listBetween(
			scope,
			isoDate(`${input.year}-01-01`),
			isoDate(`${input.year}-12-31`)
		),
		ctx.repos.projects.list(scope)
	]);
	return { year: input.year, rows: yearStatisticsRows(entries, projects) };
}

/** Stop creates the time entry (whole minutes, at least one) and removes the timer row. */
export async function stopTimer(
	ctx: UseCaseContext,
	scope: Scope,
	input: { description?: string | null | undefined; isBillable?: boolean | undefined } = {}
): Promise<Result<TimeEntry>> {
	const timer = await ctx.repos.timers.findByMember(scope, scope.memberId);
	if (!timer) return err(domainError('not_found', 'No timer is running'));
	const stoppedAt = ctx.clock.now();
	const startedAt = new Date(timer.startedAt);
	const minutes = Math.min(1440, timerMinutes(startedAt, stoppedAt));
	const now = toIsoDateTime(stoppedAt);
	const entry: TimeEntry = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
		projectId: timer.projectId,
		taskId: timer.taskId,
		memberId: scope.memberId,
		date: ctx.clock.today(),
		startTime: clockTime(startedAt),
		endTime: clockTime(stoppedAt),
		durationMinutes: minutes,
		description: input.description === undefined ? timer.description : input.description,
		isBillable: input.isBillable ?? true,
		documentLineId: null
	};
	await ctx.repos.timeEntries.insert(scope, entry);
	await ctx.repos.timers.delete(scope, timer.id);
	return ok(entry);
}

export async function discardTimer(ctx: UseCaseContext, scope: Scope): Promise<Result<void>> {
	const timer = await ctx.repos.timers.findByMember(scope, scope.memberId);
	if (!timer) return err(domainError('not_found', 'No timer is running'));
	await ctx.repos.timers.delete(scope, timer.id);
	return ok(undefined);
}

/** HH:MM in Swiss local time. */
function clockTime(instant: Date): string {
	const parts = new Intl.DateTimeFormat('de-CH', {
		timeZone: 'Europe/Zurich',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).formatToParts(instant);
	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
	return `${get('hour').padStart(2, '0')}:${get('minute')}`;
}

/** Live time entries of all live projects of one client, in one query. */
export async function listClientTimeEntries(
	ctx: UseCaseContext,
	scope: Scope,
	input: { clientId: Uuid }
): Promise<Result<TimeEntry[]>> {
	const projects = await ctx.repos.projects.list(scope);
	const ids = projects.filter((p) => p.clientId === input.clientId).map((p) => p.id);
	return ok(await ctx.repos.timeEntries.listByProjects(scope, ids));
}
