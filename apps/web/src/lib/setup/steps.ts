import type { SetupProgress, SetupStepId } from '$lib/api/types';

/**
 * The wizard's steps as the UI shows them. What is done or open comes from the
 * server (setupProgress in the core); this only adds names and the order of visits.
 */
export const SETUP_STEPS: readonly { id: SetupStepId; label: string }[] = [
	{ id: 'willkommen', label: 'Willkommen' },
	{ id: 'firma', label: 'Firma' },
	{ id: 'logo', label: 'Logo' },
	{ id: 'bezahlung', label: 'Bezahlung' },
	{ id: 'mwst', label: 'MWST' },
	{ id: 'texte', label: 'Texte' },
	{ id: 'loslegen', label: 'Loslegen' }
];

export type SetupStepState = 'current' | 'done' | 'open';

export function parseSetupStep(value: string | null, fallback: SetupStepId): SetupStepId {
	return SETUP_STEPS.find((s) => s.id === value)?.id ?? fallback;
}

export function adjacentSetupStep(step: SetupStepId, delta: 1 | -1): SetupStepId | null {
	const index = SETUP_STEPS.findIndex((s) => s.id === step);
	return SETUP_STEPS[index + delta]?.id ?? null;
}

export function setupStepPath(step: SetupStepId): string {
	return `/einrichten?schritt=${step}`;
}

/** Merges the server's status into the step bar; a skipped step simply stays `open`. */
export function setupStepStates(
	current: SetupStepId,
	progress: Pick<SetupProgress, 'steps'>
): { id: SetupStepId; label: string; state: SetupStepState; required: boolean }[] {
	return SETUP_STEPS.map((step) => {
		const status = progress.steps.find((s) => s.id === step.id);
		return {
			...step,
			required: status?.required ?? false,
			state: step.id === current ? 'current' : status?.status === 'done' ? 'done' : 'open'
		};
	});
}
