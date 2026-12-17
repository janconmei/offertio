import { createApiClient } from '$lib/api/client';
import type {
	Client,
	Expense,
	Member,
	Payment,
	PipelineWithDocuments,
	SetupView,
	TimeEntry
} from '$lib/api/types';
import { monthRange, todayZurich } from '$lib/format';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	const api = createApiClient(fetch);
	const today = todayZurich();
	const month = monthRange(today);
	const [pipelines, clients, entries, expenses, payments, setup, me] = await Promise.all([
		api.get<PipelineWithDocuments[]>('/pipelines?includeArchived=true'),
		api.get<Client[]>('/clients?includeDeleted=true'),
		api.get<TimeEntry[]>(`/time-entries?from=${month.from}&to=${month.to}`),
		api.get<Expense[]>(`/expenses?from=${month.from}&to=${month.to}`),
		api.get<Payment[]>('/payments'),
		api.get<SetupView>('/organisation/setup'),
		api.get<Member>('/me')
	]);
	const paidByInvoice: Record<string, number> = {};
	for (const payment of payments)
		paidByInvoice[payment.documentId] = (paidByInvoice[payment.documentId] ?? 0) + payment.amount;
	return {
		pipelines,
		clients,
		entries,
		expenses: expenses.filter((e) => !e.isRecurring),
		payments,
		paidByInvoice,
		firstName: me.firstName?.trim() || null,
		setup: setup.progress,
		today,
		month
	};
};
