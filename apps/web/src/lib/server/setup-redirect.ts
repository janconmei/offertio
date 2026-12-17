import { cachedOnboarded, rememberOnboarded } from '$lib/server/session-cache';
import { setupEntryPath } from '$lib/setup/first-run';
import type { SetupView } from '$lib/api/types';

/**
 * Decides whether this page view goes to the setup wizard first. Costs nothing once
 * the wizard was shown or finished; a failing read just skips the wizard, it must
 * never stand between a user and their app.
 */
export async function setupRedirectTarget(input: {
	userId: string;
	seen: boolean;
	path: string;
	readSetup: () => Promise<SetupView>;
}): Promise<string | null> {
	if (input.seen || cachedOnboarded(input.userId)) return null;
	let view: SetupView;
	try {
		view = await input.readSetup();
	} catch {
		return null;
	}
	if (!view.progress.autoShow) {
		rememberOnboarded(input.userId);
		return null;
	}
	return setupEntryPath(input.path);
}
