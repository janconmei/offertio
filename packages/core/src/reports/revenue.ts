import { isoDateYear, type IsoDate } from '../shared/dates';
import type { Document } from '../documents/document';
import type { Payment } from '../documents/payment';
import { isRecurringTemplate, type Expense } from '../expenses/expense';

export interface RevenueEntry {
	documentId: string;
	clientId: string;
	kind: 'invoice' | 'credit_note';
	/** The day it counts: last payment of an invoice, issue date of a credit note. */
	date: IsoDate;
	/** Rappen; negative for a credit note. */
	amount: number;
}

interface PipelineDocuments {
	pipeline: { clientId: string };
	documents: readonly Document[];
}

/**
 * Revenue as docs/decisions.md Nr. 22 defines it: fully paid invoices minus the credit
 * notes that correct them. The pages compute the same list in apps/web/src/lib/revenue.ts
 * from the API; the two have to stay in step.
 */
export function revenueEntries(
	pipelines: readonly PipelineDocuments[],
	payments: readonly Pick<Payment, 'documentId' | 'paidOn'>[]
): RevenueEntry[] {
	const lastPayment = new Map<string, IsoDate>();
	for (const payment of payments) {
		const known = lastPayment.get(payment.documentId);
		if (!known || payment.paidOn > known) lastPayment.set(payment.documentId, payment.paidOn);
	}
	const paidInvoices = new Set(
		pipelines.flatMap((p) =>
			p.documents.filter((d) => d.type === 'invoice' && d.status === 'paid').map((d) => d.id)
		)
	);

	const entries: RevenueEntry[] = [];
	for (const { pipeline, documents } of pipelines) {
		for (const doc of documents) {
			if (doc.type === 'invoice' && doc.status === 'paid') {
				entries.push({
					documentId: doc.id,
					clientId: pipeline.clientId,
					kind: 'invoice',
					date: lastPayment.get(doc.id) ?? doc.issueDate,
					amount: doc.total
				});
			} else if (
				doc.type === 'credit_note' &&
				doc.finalizedAt !== null &&
				paidInvoices.has(doc.correctsDocumentId)
			) {
				entries.push({
					documentId: doc.id,
					clientId: pipeline.clientId,
					kind: 'credit_note',
					date: doc.issueDate,
					amount: -doc.total
				});
			}
		}
	}
	return entries;
}

/** Years worth a statement, newest first; the running year is always offered. */
export function statementYears(
	revenue: readonly Pick<RevenueEntry, 'date'>[],
	expenses: readonly Pick<Expense, 'date' | 'isRecurring' | 'parentExpenseId'>[],
	currentYear: number
): number[] {
	const years = new Set([currentYear]);
	for (const entry of revenue) years.add(isoDateYear(entry.date));
	for (const expense of expenses)
		if (!isRecurringTemplate(expense)) years.add(isoDateYear(expense.date));
	return [...years].sort((a, b) => b - a);
}
