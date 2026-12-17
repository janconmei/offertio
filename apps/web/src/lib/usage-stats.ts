/**
 * What the usage statistics (Vercel Web Analytics) may see of a page address: the path, never
 * the query or the fragment. Filters and search terms are typed by the user (a client tag, for
 * instance) and the privacy notice promises that no content leaves the app this way.
 */
export function withoutQuery<T extends { url: string }>(event: T): T {
	return { ...event, url: event.url.replace(/[?#].*$/, '') };
}
