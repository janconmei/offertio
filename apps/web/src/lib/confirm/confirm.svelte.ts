/**
 * In-app confirmation instead of window.confirm: styled, keyboard-friendly and
 * testable. ConfirmDialog.svelte (mounted once in the app layout) renders the
 * pending request; callers simply await the answer.
 */
export interface ConfirmOptions {
	title: string;
	description?: string;
	confirmLabel?: string;
	destructive?: boolean;
}

interface PendingConfirm extends ConfirmOptions {
	resolve: (answer: boolean) => void;
}

export const confirmState = $state<{ pending: PendingConfirm | null }>({ pending: null });

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
	confirmState.pending?.resolve(false);
	return new Promise((resolve) => {
		confirmState.pending = { ...options, resolve };
	});
}

export function answerConfirm(answer: boolean): void {
	const pending = confirmState.pending;
	confirmState.pending = null;
	pending?.resolve(answer);
}
