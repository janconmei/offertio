import { createRoute, z } from '@hono/zod-openapi';
import {
	CreateProjectInputSchema,
	CreateTaskInputSchema,
	CreateTimeEntryInputSchema,
	IsoDateSchema,
	ProjectSchema,
	StartTimerInputSchema,
	TaskSchema,
	TimeEntrySchema,
	TimeYearStatisticsSchema,
	TimerSchema,
	UpdateProjectInputSchema,
	UpdateTaskInputSchema,
	UpdateTimeEntryInputSchema,
	UpdateTimerInputSchema,
	UuidSchema,
	continueTimeEntry,
	createProject,
	createTask,
	createTimeEntry,
	deleteProject,
	deleteTask,
	deleteTimeEntry,
	listClientTimeEntries,
	discardTimer,
	domainError,
	err,
	ok,
	runningTimerView,
	startTimer,
	stopTimer,
	timeYearStatistics,
	updateProject,
	updateTask,
	updateTimeEntry,
	updateTimer
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { named } from '../lib/schema';
import { createdResponses, okResponses, DeletedSchema } from '../lib/errors';
import { fail, respond } from '../lib/respond';

const idParam = z.object({ id: UuidSchema });
const json = <T extends z.ZodType>(schema: T) => ({
	body: { content: { 'application/json': { schema } } }
});
const ProjectResponse = named(ProjectSchema, 'Project');
const TaskResponse = named(TaskSchema, 'Task');
const EntryResponse = named(TimeEntrySchema, 'TimeEntry');
const TimerResponse = named(TimerSchema, 'Timer');

const listProjects = createRoute({
	method: 'get',
	path: '/projects',
	tags: ['time'],
	summary: 'List projects',
	responses: okResponses(z.array(ProjectResponse), 'Projects')
});
const postProject = createRoute({
	method: 'post',
	path: '/projects',
	tags: ['time'],
	summary: 'Create a project',
	request: json(named(CreateProjectInputSchema, 'CreateProjectInput')),
	responses: createdResponses(ProjectResponse, 'Created project')
});
const patchProject = createRoute({
	method: 'patch',
	path: '/projects/{id}',
	tags: ['time'],
	summary: 'Update a project',
	request: {
		params: idParam,
		...json(named(UpdateProjectInputSchema.omit({ projectId: true }), 'UpdateProjectInput'))
	},
	responses: okResponses(ProjectResponse, 'Updated project')
});
const deleteProjectRoute = createRoute({
	method: 'delete',
	path: '/projects/{id}',
	tags: ['time'],
	summary: 'Trash a project with its tasks and entries',
	request: { params: idParam },
	responses: okResponses(ProjectResponse, 'Trashed project')
});

const listTasks = createRoute({
	method: 'get',
	path: '/projects/{id}/tasks',
	tags: ['time'],
	summary: 'Tasks of a project',
	request: { params: idParam },
	responses: okResponses(z.array(TaskResponse), 'Tasks')
});
const postTask = createRoute({
	method: 'post',
	path: '/projects/{id}/tasks',
	tags: ['time'],
	summary: 'Create a task',
	request: {
		params: idParam,
		...json(named(CreateTaskInputSchema.omit({ projectId: true }), 'CreateTaskInput'))
	},
	responses: createdResponses(TaskResponse, 'Created task')
});
const patchTask = createRoute({
	method: 'patch',
	path: '/tasks/{id}',
	tags: ['time'],
	summary: 'Update a task',
	request: {
		params: idParam,
		...json(named(UpdateTaskInputSchema.omit({ taskId: true }), 'UpdateTaskInput'))
	},
	responses: okResponses(TaskResponse, 'Updated task')
});
const deleteTaskRoute = createRoute({
	method: 'delete',
	path: '/tasks/{id}',
	tags: ['time'],
	summary: 'Trash a task with its entries',
	request: { params: idParam },
	responses: okResponses(TaskResponse, 'Trashed task')
});

const listAllTasks = createRoute({
	method: 'get',
	path: '/tasks',
	tags: ['time'],
	summary: 'All live tasks of the organisation',
	responses: okResponses(z.array(TaskResponse), 'Tasks')
});
const listEntries = createRoute({
	method: 'get',
	path: '/time-entries',
	tags: ['time'],
	summary: 'Time entries in a date range, or of one project',
	request: {
		query: z.object({
			from: IsoDateSchema.optional(),
			to: IsoDateSchema.optional(),
			projectId: UuidSchema.optional(),
			clientId: UuidSchema.optional()
		})
	},
	responses: okResponses(z.array(EntryResponse), 'Time entries')
});
const postEntry = createRoute({
	method: 'post',
	path: '/time-entries',
	tags: ['time'],
	summary: 'Record time',
	request: json(named(CreateTimeEntryInputSchema, 'CreateTimeEntryInput')),
	responses: createdResponses(EntryResponse, 'Created entry')
});
const patchEntry = createRoute({
	method: 'patch',
	path: '/time-entries/{id}',
	tags: ['time'],
	summary: 'Update an unbilled entry',
	request: {
		params: idParam,
		...json(named(UpdateTimeEntryInputSchema.omit({ entryId: true }), 'UpdateTimeEntryInput'))
	},
	responses: okResponses(EntryResponse, 'Updated entry')
});
const deleteEntryRoute = createRoute({
	method: 'delete',
	path: '/time-entries/{id}',
	tags: ['time'],
	summary: 'Trash an unbilled entry',
	request: { params: idParam },
	responses: okResponses(EntryResponse, 'Trashed entry')
});

const getTimer = createRoute({
	method: 'get',
	path: '/timer',
	tags: ['time'],
	summary: 'The caller’s running timer, if any',
	responses: okResponses(
		z
			.object({
				timer: TimerResponse.nullable(),
				project: ProjectResponse.nullable(),
				task: TaskResponse.nullable()
			})
			.openapi('TimerView'),
		'Timer'
	)
});
const postTimerStart = createRoute({
	method: 'post',
	path: '/timer/start',
	tags: ['time'],
	summary: 'Start the timer',
	request: json(named(StartTimerInputSchema, 'StartTimerInput')),
	responses: createdResponses(TimerResponse, 'Running timer')
});
const postTimerStop = createRoute({
	method: 'post',
	path: '/timer/stop',
	tags: ['time'],
	summary: 'Stop the timer into a time entry',
	request: json(
		z
			.object({
				description: z.string().max(10_000).nullable().optional(),
				isBillable: z.boolean().optional()
			})
			.openapi('StopTimerInput')
	),
	responses: createdResponses(EntryResponse, 'Created entry')
});
const patchTimer = createRoute({
	method: 'patch',
	path: '/timer',
	tags: ['time'],
	summary: 'Edit task and description of the running timer',
	request: json(named(UpdateTimerInputSchema, 'UpdateTimerInput')),
	responses: okResponses(TimerResponse, 'Running timer')
});
const postEntryContinue = createRoute({
	method: 'post',
	path: '/time-entries/{id}/continue',
	tags: ['time'],
	summary: 'Start a new timer from a past entry',
	request: { params: idParam },
	responses: createdResponses(TimerResponse, 'Running timer')
});
const getYearStatistics = createRoute({
	method: 'get',
	path: '/time-statistics/{year}',
	tags: ['time'],
	summary: 'Recorded time and value per project and month of a calendar year',
	request: { params: z.object({ year: z.coerce.number().int().min(2000).max(2100) }) },
	responses: okResponses(named(TimeYearStatisticsSchema, 'TimeYearStatistics'), 'Statistics')
});
const deleteTimer = createRoute({
	method: 'delete',
	path: '/timer',
	tags: ['time'],
	summary: 'Discard the running timer',
	responses: okResponses(DeletedSchema, 'Discarded')
});

export const timeRouter = createRouter()
	.openapi(listProjects, async (c) => c.json(await c.var.ctx.repos.projects.list(c.var.scope), 200))
	.openapi(postProject, async (c) =>
		respond(c, await createProject(c.var.ctx, c.var.scope, c.req.valid('json')), 201)
	)
	.openapi(patchProject, async (c) =>
		respond(
			c,
			await updateProject(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				projectId: c.req.valid('param').id
			}),
			200
		)
	)
	.openapi(deleteProjectRoute, async (c) =>
		respond(
			c,
			await deleteProject(c.var.ctx, c.var.scope, { projectId: c.req.valid('param').id }),
			200
		)
	)
	.openapi(listTasks, async (c) => {
		const project = await c.var.ctx.repos.projects.findById(c.var.scope, c.req.valid('param').id);
		if (!project) return fail(c, domainError('not_found', 'Project not found'));
		return c.json(await c.var.ctx.repos.tasks.listByProject(c.var.scope, project.id), 200);
	})
	.openapi(postTask, async (c) =>
		respond(
			c,
			await createTask(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				projectId: c.req.valid('param').id
			}),
			201
		)
	)
	.openapi(patchTask, async (c) =>
		respond(
			c,
			await updateTask(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				taskId: c.req.valid('param').id
			}),
			200
		)
	)
	.openapi(deleteTaskRoute, async (c) =>
		respond(c, await deleteTask(c.var.ctx, c.var.scope, { taskId: c.req.valid('param').id }), 200)
	)
	.openapi(listAllTasks, async (c) => c.json(await c.var.ctx.repos.tasks.list(c.var.scope), 200))
	.openapi(listEntries, async (c) => {
		const { from, to, projectId, clientId } = c.req.valid('query');
		if (clientId)
			return respond(c, await listClientTimeEntries(c.var.ctx, c.var.scope, { clientId }), 200);
		if (projectId)
			return c.json(await c.var.ctx.repos.timeEntries.listByProject(c.var.scope, projectId), 200);
		const today = c.var.ctx.clock.today();
		// Without a range: the current month, never the whole history.
		const monthStart = `${today.slice(0, 8)}01` as typeof today;
		return c.json(
			await c.var.ctx.repos.timeEntries.listBetween(c.var.scope, from ?? monthStart, to ?? today),
			200
		);
	})
	.openapi(postEntry, async (c) =>
		respond(c, await createTimeEntry(c.var.ctx, c.var.scope, c.req.valid('json')), 201)
	)
	.openapi(patchEntry, async (c) =>
		respond(
			c,
			await updateTimeEntry(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				entryId: c.req.valid('param').id
			}),
			200
		)
	)
	.openapi(deleteEntryRoute, async (c) =>
		respond(
			c,
			await deleteTimeEntry(c.var.ctx, c.var.scope, { entryId: c.req.valid('param').id }),
			200
		)
	)
	.openapi(getYearStatistics, async (c) =>
		c.json(await timeYearStatistics(c.var.ctx, c.var.scope, c.req.valid('param')), 200)
	)
	.openapi(getTimer, async (c) => c.json(await runningTimerView(c.var.ctx, c.var.scope), 200))
	.openapi(postTimerStart, async (c) =>
		respond(c, await startTimer(c.var.ctx, c.var.scope, c.req.valid('json')), 201)
	)
	.openapi(postTimerStop, async (c) =>
		respond(c, await stopTimer(c.var.ctx, c.var.scope, c.req.valid('json')), 201)
	)
	.openapi(patchTimer, async (c) =>
		respond(c, await updateTimer(c.var.ctx, c.var.scope, c.req.valid('json')), 200)
	)
	.openapi(postEntryContinue, async (c) =>
		respond(
			c,
			await continueTimeEntry(c.var.ctx, c.var.scope, { entryId: c.req.valid('param').id }),
			201
		)
	)
	.openapi(deleteTimer, async (c) => {
		const result = await discardTimer(c.var.ctx, c.var.scope);
		return respond(c, result.ok ? ok({ ok: true as const }) : err(result.error), 200);
	});
