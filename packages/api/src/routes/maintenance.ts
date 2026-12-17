import { createRoute, z } from '@hono/zod-openapi';
import { runDailySweep } from '@offertio/core';
import { createRouter } from '../lib/app';
import { named } from '../lib/schema';
import { okResponses } from '../lib/errors';
import { respond } from '../lib/respond';

const SweepResponse = named(
	z.object({ expensesCreated: z.number().int(), offersExpired: z.number().int() }),
	'SweepResult'
);

const sweepRoute = createRoute({
	method: 'post',
	path: '/maintenance/sweep',
	tags: ['maintenance'],
	summary: 'Book due recurring expenses and expire overdue offers',
	responses: okResponses(SweepResponse, 'What the sweep changed')
});

export const maintenanceRouter = createRouter().openapi(sweepRoute, async (c) =>
	respond(c, await runDailySweep(c.var.ctx, c.var.scope), 200)
);
