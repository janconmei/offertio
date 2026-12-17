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
import { recordPayment } from './documents/payments';
import { analyticsReport } from './analytics';

const scope = testScope();

async function setup() {
	const ctx = testContext({ clock: fixedClock('2026-11-09T10:00:00Z') });
	seedOrganisation(ctx);
	const client = unwrap(await createClient(ctx, scope, testClientInput()));
	const pipeline = unwrap(
		await createPipeline(ctx, scope, { clientId: client.id, title: 'Website' })
	);
	const created = unwrap(
		await createDocument(ctx, scope, {
			pipelineId: pipeline.id,
			type: 'invoice',
			lines: [{ name: 'Beratung', quantity: 2, unit: 'hour', unitPrice: rappen(10000), vatRate: 0 }]
		} as never)
	);
	const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
	return { ctx, client, invoice };
}

describe('analyticsReport', () => {
	it('reads revenue per item through the lines of the paid invoices', async () => {
		const { ctx, client, invoice } = await setup();
		unwrap(
			await recordPayment(ctx, scope, {
				documentId: invoice.id,
				amount: invoice.total,
				paidOn: isoDate('2026-10-05')
			} as never)
		);
		const report = unwrap(
			await analyticsReport(ctx, scope, {
				from: isoDate('2026-01-01'),
				to: isoDate('2026-12-31')
			})
		);
		expect(report.kpis.revenue).toBe(invoice.total);
		expect(report.revenue.byItem.map((row) => row.name)).toEqual(['Beratung']);
		expect(report.revenue.byClient[0]?.id).toBe(client.id);
		expect(report.options.clients.map((c) => c.id)).toEqual([client.id]);
	});

	it('covers the whole history without a period', async () => {
		const { ctx } = await setup();
		const report = unwrap(await analyticsReport(ctx, scope, {}));
		expect(report.unit).toBe('year');
		expect(report.buckets).toEqual(['2026']);
		expect(report.kpis.openInvoices).toBe(1);
	});

	it('is a read: nothing changes', async () => {
		const { ctx } = await setup();
		const before = await ctx.repos.documents.list(scope);
		unwrap(await analyticsReport(ctx, scope, {}));
		expect(await ctx.repos.documents.list(scope)).toEqual(before);
	});
});
