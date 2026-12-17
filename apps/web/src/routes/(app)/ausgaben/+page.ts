import { createApiClient } from '$lib/api/client';
import type { Expense, ExpenseOverview, Project } from '$lib/api/types';
import { monthRange, todayZurich } from '$lib/format';
import { parseYearParam } from '$lib/expenses/page-state';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, url }) => {
	const api = createApiClient(fetch);
	const today = todayZurich();
	const currentYear = Number(today.slice(0, 4));
	const monat = url.searchParams.get('monat');
	const month = monthRange(monat ?? today);
	const year = parseYearParam(url.searchParams.get('jahr'), currentYear);
	const [expenses, overview, projects] = await Promise.all([
		api.get<Expense[]>(`/expenses?from=${month.from}&to=${month.to}`),
		api.get<ExpenseOverview>(`/expenses/overview?year=${year}`),
		api.get<Project[]>('/projects')
	]);
	return {
		expenses: expenses.filter((e) => !e.isRecurring),
		overview,
		recurring: overview.templates.map((t) => t.expense),
		projects,
		month,
		monat,
		currentYear
	};
};
