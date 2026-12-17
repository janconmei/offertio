import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SetupView } from '$lib/api/types';
import { clearSessionCache } from './session-cache';
import { setupRedirectTarget } from './setup-redirect';

const view = (autoShow: boolean) =>
	({ progress: { autoShow }, suggestions: {} }) as unknown as SetupView;

beforeEach(clearSessionCache);

describe('setupRedirectTarget', () => {
	it('sends a brand-new account to the wizard, keeping where it was going', async () => {
		const target = await setupRedirectTarget({
			userId: 'u1',
			seen: false,
			path: '/kunden',
			readSetup: async () => view(true)
		});
		expect(target).toBe('/einrichten?weiter=%2Fkunden');
	});

	it('never redirects a browser that has already shown the wizard, and asks nothing', async () => {
		const readSetup = vi.fn(async () => view(true));
		const target = await setupRedirectTarget({ userId: 'u1', seen: true, path: '/', readSetup });
		expect(target).toBeNull();
		expect(readSetup).not.toHaveBeenCalled();
	});

	it('remembers an account past onboarding, so later views cost nothing', async () => {
		const readSetup = vi.fn(async () => view(false));
		expect(
			await setupRedirectTarget({ userId: 'u2', seen: false, path: '/', readSetup })
		).toBeNull();
		expect(
			await setupRedirectTarget({ userId: 'u2', seen: false, path: '/', readSetup })
		).toBeNull();
		expect(readSetup).toHaveBeenCalledTimes(1);
	});

	it('does not stand in the way when reading fails', async () => {
		const target = await setupRedirectTarget({
			userId: 'u3',
			seen: false,
			path: '/',
			readSetup: async () => {
				throw new Error('down');
			}
		});
		expect(target).toBeNull();
	});
});
