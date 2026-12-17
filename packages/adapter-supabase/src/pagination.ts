import type { PostgrestError } from '@supabase/supabase-js';

/** PostgREST answers at most this many rows per request (Supabase default `max-rows`). */
export const PAGE_SIZE = 1000;

type Page = { data: unknown[] | null; error: PostgrestError | null };

export interface PagedQuery extends PromiseLike<Page> {
	order(column: string): PagedQuery;
	range(from: number, to: number): PagedQuery;
}

/**
 * Runs a list query page by page, so a list is never silently cut off at the server
 * limit. The id makes the order total; without it rows could repeat or go missing
 * between pages. An error on any page yields no rows at all.
 */
export async function fetchAllPages(
	query: PagedQuery
): Promise<{ rows: unknown[]; error: PostgrestError | null }> {
	const ordered = query.order('id');
	const rows: unknown[] = [];
	for (let from = 0; ; from += PAGE_SIZE) {
		const { data, error } = await ordered.range(from, from + PAGE_SIZE - 1);
		if (error) return { rows: [], error };
		const page = data ?? [];
		rows.push(...page);
		if (page.length < PAGE_SIZE) return { rows, error: null };
	}
}
