/**
 * Makes a whole table row or card act as a link to `href` without a second focus
 * stop: the row's own link stays the keyboard target, a plain left click anywhere
 * else on the row navigates. Modifier clicks, clicks on nested controls and
 * text selection are left alone so copying and "open in new tab" keep working.
 */
export interface RowClickEvent {
	button: number;
	metaKey: boolean;
	ctrlKey: boolean;
	shiftKey: boolean;
	altKey: boolean;
	target: EventTarget | null;
}

export function shouldFollowRow(event: RowClickEvent, selection = ''): boolean {
	if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
		return false;
	const target = event.target as { closest?: (selector: string) => unknown } | null;
	if (target?.closest?.('a,button,input,select,textarea,[role=button]')) return false;
	return selection === '';
}

export function rowLink(href: string, navigate: (href: string) => unknown) {
	return (event: MouseEvent) => {
		if (!shouldFollowRow(event, window.getSelection()?.toString() ?? '')) return;
		void navigate(href);
	};
}
