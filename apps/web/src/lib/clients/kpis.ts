import type { ApiDocument, Payment, PipelineWithDocuments } from '$lib/api/types';
import { revenueEntries } from '$lib/revenue';

export interface ClientKpi {
	/** Paid invoices minus the credit notes that correct them, in Rappen. */
	revenue: number;
	/** Offers and invoices, as the old client list counted them. */
	documents: number;
	/** ISO date or timestamp of the last contact, null without documents. */
	lastActivity: string | null;
}

function datesOf(doc: ApiDocument): (string | null)[] {
	const common = [doc.sentAt];
	if (doc.type === 'offer') return [...common, doc.acceptedAt, doc.rejectedAt];
	if (doc.type === 'delivery_note') return [...common, doc.deliveredAt];
	return common;
}

/** Revenue and activity per client, computed from what the list already loads. */
export function clientKpis(
	pipelines: PipelineWithDocuments[],
	payments: Payment[]
): Map<string, ClientKpi> {
	const paidOn = new Map<string, string>();
	for (const payment of payments) {
		const known = paidOn.get(payment.documentId);
		if (!known || payment.paidOn > known) paidOn.set(payment.documentId, payment.paidOn);
	}

	const result = new Map<string, ClientKpi>();
	const createdByClient = new Map<string, string | null>();
	for (const { pipeline, documents } of pipelines) {
		const kpi = result.get(pipeline.clientId) ?? { revenue: 0, documents: 0, lastActivity: null };
		let created: string | null = null;
		for (const doc of documents) {
			if (doc.type === 'offer' || doc.type === 'invoice') kpi.documents += 1;
			for (const value of [...datesOf(doc), paidOn.get(doc.id) ?? null]) {
				if (value && (!kpi.lastActivity || value > kpi.lastActivity)) kpi.lastActivity = value;
			}
			if (!created || doc.createdAt > created) created = doc.createdAt;
		}
		// Creating a draft is not contact with the client: only a fallback.
		createdByClient.set(
			pipeline.clientId,
			[createdByClient.get(pipeline.clientId) ?? null, created]
				.filter((v): v is string => v !== null)
				.sort()
				.at(-1) ?? null
		);
		result.set(pipeline.clientId, kpi);
	}
	for (const entry of revenueEntries(pipelines, payments)) {
		const kpi = result.get(entry.clientId);
		if (kpi) kpi.revenue += entry.amount;
	}
	for (const [clientId, kpi] of result) kpi.lastActivity ??= createdByClient.get(clientId) ?? null;
	return result;
}

const DAY = 24 * 60 * 60 * 1000;

export type Inactivity = 'active' | 'warning' | 'error';

/** Under three months active, up to six a warning, beyond or never an error. */
export function inactivity(last: string | null, now: Date = new Date()): Inactivity {
	if (!last) return 'error';
	const months = (now.getTime() - new Date(last).getTime()) / (30 * DAY);
	if (months >= 6) return 'error';
	return months >= 3 ? 'warning' : 'active';
}

export interface InactiveClient<T> {
	client: T;
	lastActivity: string | null;
	state: Exclude<Inactivity, 'active'>;
}

/** The dashboard's «Kunden ohne Kontakt»: the five longest silent, never-contacted first. */
export function inactiveClients<T extends { id: string; deletedAt: string | null }>(
	clients: readonly T[],
	kpis: ReadonlyMap<string, ClientKpi>,
	now: Date = new Date()
): InactiveClient<T>[] {
	const silent: InactiveClient<T>[] = [];
	for (const client of clients) {
		if (client.deletedAt !== null) continue;
		const lastActivity = kpis.get(client.id)?.lastActivity ?? null;
		const state = inactivity(lastActivity, now);
		if (state !== 'active') silent.push({ client, lastActivity, state });
	}
	const moment = (value: string | null) => (value ? new Date(value).getTime() : 0);
	return silent.sort((a, b) => moment(a.lastActivity) - moment(b.lastActivity)).slice(0, 5);
}

export function relativeDate(last: string | null, now: Date = new Date()): string {
	if (!last) return 'Noch kein Kontakt';
	const days = Math.floor((now.getTime() - new Date(last).getTime()) / DAY);
	if (days <= 0) return 'Heute';
	if (days === 1) return 'Gestern';
	if (days < 7) return `vor ${days} Tagen`;
	if (days < 30) return `vor ${Math.floor(days / 7)} Wochen`;
	if (days < 365) return `vor ${Math.floor(days / 30)} Monaten`;
	return `vor ${Math.floor(days / 365)} Jahren`;
}
