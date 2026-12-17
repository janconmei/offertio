import { toIsoDateTime } from '../../shared/dates';
import { domainError, err, ok, type Result } from '../../shared/result';
import { paidTotal } from '../../documents/payment';
import {
	REMINDER_DEFAULT_FEES,
	defaultReminderDueOn,
	nextReminderLevel,
	type Reminder
} from '../../documents/reminder';
import { isInvoiceOverdue } from '../../documents/status';
import {
	DEFAULT_TEMPLATES_DE,
	renderTemplate,
	type TextTemplateKind
} from '../../crosscutting/text-template';
import type { Scope, UseCaseContext } from '../../ports';
import { loadDocument, loadPipeline, logSystemActivity } from '../shared';
import type { CreateReminderInput } from './inputs';
import { ensureReminderPdf } from './render-extras';
import { documentTemplateValues } from './template-values';

/**
 * Reminders go out in order 1 -> 2 -> 3, only for finalized invoices that are
 * overdue and not fully paid. The text is snapshotted from the template.
 */
export async function createReminder(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreateReminderInput
): Promise<Result<Reminder>> {
	const loaded = await loadDocument(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	const invoice = loaded.value;
	if (invoice.type !== 'invoice') {
		return err(domainError('validation', 'Reminders belong to invoices', { type: invoice.type }));
	}
	if (invoice.finalizedAt === null || invoice.status === 'cancelled') {
		return err(
			domainError('precondition_failed', 'Invoice is not open', { status: invoice.status })
		);
	}

	const payments = await ctx.repos.payments.listByDocument(scope, invoice.id);
	if (paidTotal(payments) >= invoice.total) {
		return err(domainError('precondition_failed', 'Invoice is already paid'));
	}
	const today = ctx.clock.today();
	if (!isInvoiceOverdue(invoice.status, invoice.dueDate, today)) {
		return err(
			domainError('precondition_failed', 'Invoice is not overdue yet', { dueDate: invoice.dueDate })
		);
	}

	const existing = await ctx.repos.reminders.listByDocument(scope, invoice.id);
	const level = nextReminderLevel(existing);
	if (level === null) {
		return err(domainError('precondition_failed', 'All three reminder levels were already issued'));
	}

	const issuedOn = input.issuedOn ?? today;
	const kind: TextTemplateKind = `reminder_${level}`;
	const template = await ctx.repos.textTemplates.find(scope, kind, invoice.language);
	const text = renderTemplate(
		input.text ?? template?.body ?? DEFAULT_TEMPLATES_DE[kind],
		documentTemplateValues(invoice)
	);

	const now = toIsoDateTime(ctx.clock.now());
	const reminder: Reminder = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		documentId: invoice.id,
		level,
		issuedOn,
		dueOn: input.dueOn ?? defaultReminderDueOn(issuedOn),
		fee: input.fee ?? REMINDER_DEFAULT_FEES[level],
		text,
		pdfFileId: null,
		sentAt: null,
		createdBy: scope.memberId
	};
	await ctx.repos.reminders.insert(scope, reminder);
	// Freeze the PDF now, with the amount open at this moment; a failure here does not
	// lose the reminder (sending freezes it, until then downloads render it).
	let stored: Reminder | null = null;
	try {
		const rendered = await ensureReminderPdf(ctx, scope, {
			documentId: invoice.id,
			reminderId: reminder.id
		});
		if (rendered.ok) stored = await ctx.repos.reminders.findById(scope, reminder.id);
	} catch {
		// Storage hiccup: the reminder stands, its PDF is rendered on download.
	}

	const pipeline = await loadPipeline(ctx, scope, invoice.pipelineId);
	if (pipeline.ok) {
		await logSystemActivity(ctx, scope, {
			clientId: pipeline.value.clientId,
			documentId: invoice.id,
			content: `${REMINDER_LABELS_DE[level]} zu Rechnung ${invoice.number ?? ''} erstellt`
		});
	}
	return ok(stored ?? reminder);
}

export const REMINDER_LABELS_DE = {
	1: 'Zahlungserinnerung',
	2: '1. Mahnung',
	3: '2. Mahnung'
} as const;
