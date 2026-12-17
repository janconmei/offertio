/**
 * Collapsed state of the desktop sidebar, stored per browser. app.html applies the stored
 * value as `data-sidebar` before the first paint, and the layout reacts to that attribute
 * in CSS, so server-rendered markup and a collapsed sidebar never disagree visibly.
 * The key is the old app's, so the choice survives the cutover on the same domain.
 */
export const SIDEBAR_KEY = 'sidebar-collapsed';

function fromDocument(): boolean {
	if (typeof document === 'undefined') return false;
	return document.documentElement.dataset['sidebar'] === 'collapsed';
}

/** On the server it stays expanded; in the browser it starts from what app.html applied. */
export const sidebar = $state<{ collapsed: boolean }>({ collapsed: fromDocument() });

export function toggleSidebar(): void {
	sidebar.collapsed = !sidebar.collapsed;
	const { dataset } = document.documentElement;
	if (sidebar.collapsed) dataset['sidebar'] = 'collapsed';
	else delete dataset['sidebar'];
	try {
		localStorage.setItem(SIDEBAR_KEY, String(sidebar.collapsed));
	} catch {
		// private mode: the choice lasts for this page view only
	}
}
