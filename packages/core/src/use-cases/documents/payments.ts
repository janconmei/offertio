import { toIsoDateTime } from '../../shared/dates';
import type { Uuid } from '../../shared/ids';
import { formatChf } from '../../shared/money';
import { domainError, err, ok, type Result } from '../../shared/result';
import type { Invoice } from '../../documents/document';
import { paidTotal, type Payment } from '../../documents/payment';
import { deriveInvoiceStatus, transition } from '../../documents/status';
import type { Scope, UseCaseContext } from '../../ports';
import {
	loadDocument,
	loadPipeline,
	logSystemActivity,
	refreshPipelineStatus,
	touch
} from '../shared';
import type { RecordPaymentInput } from './inputs';

export interface PaymentResult {
	payment: Payment;
	invoice: Invoice;
}

async function loadPayableInvoice(
	ctx: UseCaseContext,
	scope: Scope,
	documentId: Uuid
): Promise<Result<Invoice>> {
	const loaded = await loadDocument(ctx, scope, documentId);
	if (!loaded.ok) return loaded;
	const document = loaded.value;
	if (document.type !== 'invoice') {
		return err(domainError('validation', 'Payments belong to invoices', { type: document.type }));
	}
	if (document.finalizedAt === null) {
		return err(domainError('precondition_failed', 'Draft invoices cannot receive payments'));
	}
	if (document.status === 'cancelled') {
		return err(domainError('precondition_failed', 'Cancelled invoices cannot receive payments'));
	}
	return ok(document);
}

/** Invariante 8: the status follows the sum of live payments. */
async function applyPaymentsToStatus(
	ctx: UseCaseContext,
	scope: Scope,
	invoice: Invoice
): Promise<Result<Invoice>> {
	const payments = await ctx.repos.payments.listByDocument(scope, invoice.id);
	const derived = deriveInvoiceStatus(invoice.status, invoice.total, paidTotal(payments));
	if (derived === invoice.status) return ok(invoice);
	const moved = transition('invoice', invoice.status, derived);
	if (!moved.ok) return moved;
	const updated = touch(ctx, { ...invoice, status: moved.value });
	await ctx.repos.documents.update(scope, updated);
	await refreshPipelineStatus(ctx, scope, invoice.pipelineId);
	return ok(updated);
}

export async function recordPayment(
	ctx: UseCaseContext,
	scope: Scope,
	input: RecordPaymentInput
): Promise<Result<PaymentResult>> {
	const invoice = await loadPayableInvoice(ctx, scope, input.documentId);
	if (!invoice.ok) return invoice;

	const now = toIsoDateTime(ctx.clock.now());
	const payment: Payment = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		documentId: invoice.value.id,
		amount: input.amount,
		paidOn: input.paidOn,
		method: input.method ?? null,
		reference: input.reference ?? null,
		note: input.note ?? null,
		receiptFileId: null,
		createdBy: scope.memberId,
		deletedAt: null
	};
	await ctx.repos.payments.insert(scope, payment);

	const updated = await applyPaymentsToStatus(ctx, scope, invoice.value);
	if (!updated.ok) return updated;

	const pipeline = await loadPipeline(ctx, scope, invoice.value.pipelineId);
	if (pipeline.ok) {
		await logSystemActivity(ctx, scope, {
			clientId: pipeline.value.clientId,
			documentId: invoice.value.id,
			content: `Zahlung von ${formatChf(input.amount)} zu Rechnung ${invoice.value.number ?? ''} erfasst`
		});
	}
	return ok({ payment, invoice: updated.value });
}

/** Payments are append-only; a wrong entry is soft-deleted and the status re-derived. */
export async function deletePayment(
	ctx: UseCaseContext,
	scope: Scope,
	input: { paymentId: Uuid }
): Promise<Result<Invoice>> {
	const payment = await ctx.repos.payments.findById(scope, input.paymentId);
	if (!payment || payment.deletedAt !== null) {
		return err(domainError('not_found', 'Payment not found', { paymentId: input.paymentId }));
	}
	const invoice = await loadPayableInvoice(ctx, scope, payment.documentId);
	if (!invoice.ok) return invoice;

	await ctx.repos.payments.update(
		scope,
		touch(ctx, { ...payment, deletedAt: toIsoDateTime(ctx.clock.now()) })
	);
	return applyPaymentsToStatus(ctx, scope, invoice.value);
}
