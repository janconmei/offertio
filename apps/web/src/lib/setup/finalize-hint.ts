import { goto } from '$app/navigation';
import { toast } from 'svelte-sonner';
import { ApiError } from '$lib/api/client';
import type { SetupStepId } from '$lib/api/types';
import { setupStepPath } from './steps';

/** The wizard step named by a finalize failure that was missing organisation data. */
export function setupStepOfError(error: unknown): SetupStepId | null {
	if (!(error instanceof ApiError)) return null;
	const step = error.body.details?.['setupStep'];
	return typeof step === 'string' ? (step as SetupStepId) : null;
}

/** The toast after a failed finalize; missing organisation data links straight to the fix. */
export function showFinalizeError(error: unknown, fallback: string): void {
	const message = error instanceof ApiError ? error.userMessage : fallback;
	const step = setupStepOfError(error);
	if (!step) {
		toast.error(message);
		return;
	}
	toast.error(message, {
		duration: 10_000,
		action: { label: 'Jetzt ergänzen', onClick: () => void goto(setupStepPath(step)) }
	});
}
