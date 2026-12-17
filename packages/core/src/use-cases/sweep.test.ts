import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import { fixedClock } from '../ports/defaults';
import { seedOrganisation, testClientInput, testScope } from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createClient } from './clients';
import { createDocument } from './documents/create-document';
import { finalizeDocument } from './documents/finalize-document';
import { createExpense } from './expenses';
import { createPipeline } from './pipelines';
import { runDailySweep } from './sweep';

const scope = testScope();

describe('runDailySweep()', () => {
	it('books due recurring expenses and expires overdue offers, then reports nothing new', async () => {
		const ctx = testContext({ clock: fixedClock('2026-03-01T10:00:00Z') });
		seedOrganisation(ctx);
		const client = unwrap(await createClient(ctx, scope, testClientInput()));
		const pipeline = unwrap(
			await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' })
		);
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'offer',
				lines: [{ name: 'Arbeit', quantity: 1, unit: 'hour', unitPrice: rappen(10000) }]
			})
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		unwrap(
			await createExpense(ctx, scope, {
				category: 'software',
				vendor: 'Host',
				description: 'Server',
				amount: rappen(2000),
				date: isoDate('2026-03-01'),
				isRecurring: true,
				recurrenceInterval: 'monthly'
			})
		);

		const later = testContext({
			clock: fixedClock('2026-05-15T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids
		});
		expect(unwrap(await runDailySweep(later, scope))).toEqual({
			expensesCreated: 2,
			offersExpired: 1
		});
		expect(unwrap(await runDailySweep(later, scope))).toEqual({
			expensesCreated: 0,
			offersExpired: 0
		});
	});
});
