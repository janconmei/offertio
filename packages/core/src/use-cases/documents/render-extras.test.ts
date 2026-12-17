import { describe, expect, it, vi } from 'vitest';
import { isoDate } from '../../shared/dates';
import { rappen } from '../../shared/money';
import { unwrap } from '../../shared/result';
import { fixedClock } from '../../ports/defaults';
import { seedOrganisation, testClientInput, testScope } from '../../testing/fixtures';
import { testContext } from '../../testing/in-memory';
import { renderReminderPdf } from '../../pdf';
import { createClient } from '../clients';
import { createPipeline } from '../pipelines';
import { createDocument } from './create-document';
import { finalizeDocument } from './finalize-document';
import { recordPayment } from './payments';
import { createReminder } from './reminders';
import { reminderPdfBytes } from './render-extras';

vi.mock('../../pdf', async (original) => {
	const actual = await original<typeof import('../../pdf')>();
	return { ...actual, renderReminderPdf: vi.fn(actual.renderReminderPdf) };
});

const scope = testScope();

describe('reminder PDF amount', () => {
	it('counts only payments up to the reminder date', async () => {
		const ctx = testContext({ clock: fixedClock('2026-03-01T10:00:00Z') });
		seedOrganisation(ctx);
		const client = unwrap(await createClient(ctx, scope, testClientInput()));
		const pipeline = unwrap(
			await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' })
		);
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: [{ name: 'Arbeit', quantity: 1, unit: 'hour', unitPrice: rappen(100000) }],
				paymentTermsDays: 0
			})
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		const later = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids,
			files: ctx.files
		});
		unwrap(
			await recordPayment(later, scope, {
				documentId: invoice.id,
				amount: rappen(10000),
				paidOn: isoDate('2026-03-10')
			})
		);
		const reminder = unwrap(await createReminder(later, scope, { documentId: invoice.id }));
		const after = testContext({
			clock: fixedClock('2026-04-20T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids,
			files: ctx.files
		});
		unwrap(
			await recordPayment(after, scope, {
				documentId: invoice.id,
				amount: rappen(20000),
				paidOn: isoDate('2026-04-15')
			})
		);
		await ctx.repos.reminders.update(scope, { ...reminder, pdfFileId: null });

		unwrap(
			await reminderPdfBytes(after, scope, { documentId: invoice.id, reminderId: reminder.id })
		);
		expect(vi.mocked(renderReminderPdf).mock.lastCall?.[0].paid).toBe(10000);
	});
});
