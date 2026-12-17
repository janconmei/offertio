import type { Payment, PipelineWithDocuments } from '$lib/api/types';

export interface RevenueEntry {
	documentId: string;
	clientId: string;
	kind: 'invoice' | 'credit_note';
	/** The day it counts: last payment of an invoice, issue date of a credit note. */
	date: string;
	/** Rappen; negative for a credit note. */
	amount: number;
}

/**
 * Revenue as the old app and the parity test define it (docs/decisions.md, Nr. 22): fully
 * paid invoices minus the credit notes that correct them. Every page reads this one list.
 */
export function revenueEntries(
	pipelines: PipelineWithDocuments[],
	payments: Payment[]
): RevenueEntry[] {
	const lastPayment = new Map<string, string>();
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
				doc.status !== 'cancelled' &&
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
