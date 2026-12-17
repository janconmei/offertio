import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import { fixedClock } from '../ports/defaults';
import {
	seedOrganisation,
	testClientInput,
	testOrganisation,
	testScope
} from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import type { Organisation } from '../entities/organisation';
import { formatStatementDuration } from '../pdf/templates/financial-statement';
import { createClient } from './clients';
import { createPipeline } from './pipelines';
import { createDocument } from './documents/create-document';
import { finalizeDocument } from './documents/finalize-document';
import { recordPayment } from './documents/payments';
import { createExpense } from './expenses';
import { createProject, createTimeEntry } from './time';
import { financialStatementPdfBytes, financialStatementYears } from './financial-statement';

const scope = testScope();
const OUT_DIR = process.env['OFFERTIO_PDF_OUT'];

function pageCount(bytes: Uint8Array): number {
	const text = Buffer.from(bytes).toString('latin1');
	return Math.max(0, ...[...text.matchAll(/\/Count (\d+)/g)].map((m) => Number(m[1])));
}

async function setup(organisation: Partial<Organisation> = {}) {
	const ctx = testContext({ clock: fixedClock('2026-11-09T10:00:00Z') });
	seedOrganisation(ctx, testOrganisation(organisation));
	const client = unwrap(await createClient(ctx, scope, testClientInput()));
	const pipeline = unwrap(
		await createPipeline(ctx, scope, { clientId: client.id, title: 'Website Relaunch' })
	);
	const created = unwrap(
		await createDocument(ctx, scope, {
			pipelineId: pipeline.id,
			type: 'invoice',
			lines: [
				{
					name: 'Beratung',
					quantity: 10,
					unit: 'hour',
					unitPrice: rappen(15000),
					vatRate: 8.1
				}
			]
		} as never)
	);
	const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
	return { ctx, client, pipeline, invoice };
}

async function counts(ctx: ReturnType<typeof testContext>) {
	return {
		documents: (await ctx.repos.documents.list(scope)).length,
		expenses: (await ctx.repos.expenses.list(scope)).length,
		payments: (await ctx.repos.payments.list(scope)).length
	};
}

describe('financialStatementPdfBytes', () => {
	it('renders a PDF and stores nothing', async () => {
		const { ctx, invoice } = await setup();
		unwrap(
			await recordPayment(ctx, scope, {
				documentId: invoice.id,
				amount: invoice.total,
				paidOn: isoDate('2026-03-01'),
				method: 'bank'
			})
		);
		unwrap(
			await createExpense(ctx, scope, {
				date: isoDate('2026-02-01'),
				vendor: 'Beispiel GmbH',
				description: 'Büromaterial',
				category: 'office',
				amount: rappen(5000)
			})
		);
		const before = await counts(ctx);
		const filesBefore = ctx.files.files.size;
		const bytes = unwrap(await financialStatementPdfBytes(ctx, scope, { year: 2026 }));
		expect(Buffer.from(bytes).subarray(0, 4).toString()).toBe('%PDF');
		expect(pageCount(bytes)).toBe(4);
		expect(await counts(ctx)).toEqual(before);
		expect(ctx.files.files.size).toBe(filesBefore);
		if (OUT_DIR) {
			mkdirSync(OUT_DIR, { recursive: true });
			writeFileSync(`${OUT_DIR}/jahresabschluss.pdf`, bytes);
		}
	});

	it('adds the VAT page for a liable organisation and the time page when time was booked', async () => {
		const { ctx } = await setup({
			vatLiable: true,
			vatNumber: 'CHE-123.456.789 MWST',
			vatMethod: 'net_tax_rate',
			netTaxRates: [6.2],
			vatAccountingBasis: 'agreed'
		});
		const project = unwrap(await createProject(ctx, scope, { name: 'Website' }));
		unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				date: isoDate('2026-02-21'),
				durationMinutes: 90
			})
		);
		const bytes = unwrap(await financialStatementPdfBytes(ctx, scope, { year: 2026 }));
		expect(pageCount(bytes)).toBe(6);
		if (OUT_DIR) {
			mkdirSync(OUT_DIR, { recursive: true });
			writeFileSync(`${OUT_DIR}/jahresabschluss-mwst.pdf`, bytes);
		}
	});
});

describe('financialStatementYears', () => {
	it('offers the running year even without data and adds years with data', async () => {
		const { ctx } = await setup();
		expect(unwrap(await financialStatementYears(ctx, scope))).toEqual([2026]);
		unwrap(
			await createExpense(ctx, scope, {
				date: isoDate('2024-02-01'),
				vendor: 'Beispiel GmbH',
				description: 'Abo',
				category: 'software',
				amount: rappen(5000)
			})
		);
		expect(unwrap(await financialStatementYears(ctx, scope))).toEqual([2026, 2024]);
	});
});

describe('formatStatementDuration', () => {
	it('writes hours and minutes', () => {
		expect(formatStatementDuration(45)).toBe('45m');
		expect(formatStatementDuration(120)).toBe('2h');
		expect(formatStatementDuration(150)).toBe('2h 30m');
	});
});
