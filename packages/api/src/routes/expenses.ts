import { createRoute, z } from '@hono/zod-openapi';
import {
	CreateExpenseInputSchema,
	ExpenseSchema,
	IsoDateSchema,
	UpdateExpenseInputSchema,
	UuidSchema,
	createExpense,
	deleteExpense,
	getExpenseOverview,
	searchExpenses,
	updateExpense
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { named } from '../lib/schema';
import { createdResponses, okResponses } from '../lib/errors';
import { respond } from '../lib/respond';

const idParam = z.object({ id: UuidSchema });
const json = <T extends z.ZodType>(schema: T) => ({
	body: { content: { 'application/json': { schema } } }
});
const ExpenseResponse = named(ExpenseSchema, 'Expense');
const Bucket = z.object({ total: z.number().int(), count: z.number().int() });
const ExpenseOverviewResponse = named(
	z.object({
		year: z.number().int(),
		months: z.array(
			z.object({ month: z.number().int(), all: Bucket, recurring: Bucket, oneTime: Bucket })
		),
		templates: z.array(
			z.object({
				expense: ExpenseResponse,
				monthlyEquivalent: z.number().int(),
				nextDue: IsoDateSchema.nullable()
			})
		),
		activeTemplates: z.number().int(),
		monthlyRecurring: z.number().int()
	}),
	'ExpenseOverview'
);

const listExpenses = createRoute({
	method: 'get',
	path: '/expenses',
	tags: ['expenses'],
	summary: 'List expenses',
	request: {
		query: z.object({
			from: IsoDateSchema.optional(),
			to: IsoDateSchema.optional(),
			/** 'true': only the recurring templates, without running the sweep. */
			templates: z.enum(['true', 'false']).optional(),
			/** Text in vendor or description, across all months; ignores the range. */
			q: z.string().trim().min(1).max(200).optional()
		})
	},
	responses: okResponses(z.array(ExpenseResponse), 'Expenses')
});
const expenseOverview = createRoute({
	method: 'get',
	path: '/expenses/overview',
	tags: ['expenses'],
	summary: 'Monthly totals of a year and the recurring templates with their next date',
	request: {
		query: z.object({ year: z.coerce.number().int().min(2000).max(2999).optional() })
	},
	responses: okResponses(ExpenseOverviewResponse, 'Expense overview')
});
const postExpense = createRoute({
	method: 'post',
	path: '/expenses',
	tags: ['expenses'],
	summary: 'Create an expense',
	request: json(named(CreateExpenseInputSchema, 'CreateExpenseInput')),
	responses: createdResponses(ExpenseResponse, 'Created expense')
});
const patchExpense = createRoute({
	method: 'patch',
	path: '/expenses/{id}',
	tags: ['expenses'],
	summary: 'Update an expense',
	request: {
		params: idParam,
		...json(named(UpdateExpenseInputSchema.omit({ expenseId: true }), 'UpdateExpenseInput'))
	},
	responses: okResponses(ExpenseResponse, 'Updated expense')
});
const deleteExpenseRoute = createRoute({
	method: 'delete',
	path: '/expenses/{id}',
	tags: ['expenses'],
	summary: 'Trash an expense',
	request: { params: idParam },
	responses: okResponses(ExpenseResponse, 'Trashed expense')
});

export const expensesRouter = createRouter()
	.openapi(listExpenses, async (c) => {
		const { from, to, templates, q } = c.req.valid('query');
		if (q) return respond(c, await searchExpenses(c.var.ctx, c.var.scope, { query: q }), 200);
		if (templates === 'true')
			return c.json(await c.var.ctx.repos.expenses.listRecurringTemplates(c.var.scope), 200);
		return c.json(await c.var.ctx.repos.expenses.list(c.var.scope, { from, to }), 200);
	})
	.openapi(expenseOverview, async (c) =>
		respond(
			c,
			await getExpenseOverview(c.var.ctx, c.var.scope, { year: c.req.valid('query').year }),
			200
		)
	)
	.openapi(postExpense, async (c) =>
		respond(c, await createExpense(c.var.ctx, c.var.scope, c.req.valid('json')), 201)
	)
	.openapi(patchExpense, async (c) =>
		respond(
			c,
			await updateExpense(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				expenseId: c.req.valid('param').id
			}),
			200
		)
	)
	.openapi(deleteExpenseRoute, async (c) =>
		respond(
			c,
			await deleteExpense(c.var.ctx, c.var.scope, { expenseId: c.req.valid('param').id }),
			200
		)
	);
