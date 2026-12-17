/**
 * Marks that this browser has shown the wizard. Written only when the page is really
 * displayed, never by a hover preload; the redirect reads it, so nobody bounces back
 * into the wizard after looking around and nothing is ever written on a GET.
 */
export const SETUP_SEEN_COOKIE = 'offertio_setup_seen';

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/** The value is the user id, so a shared browser still greets a second account. */
export function markSetupSeen(userId: string): void {
	if (typeof document === 'undefined') return;
	document.cookie = `${SETUP_SEEN_COOKIE}=${encodeURIComponent(userId)}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax`;
}

/** Where a page visit lands instead when the wizard is due; the visit stays as the way back. */
export function setupEntryPath(path: string): string {
	return path === '/' ? '/einrichten' : `/einrichten?weiter=${encodeURIComponent(path)}`;
}
