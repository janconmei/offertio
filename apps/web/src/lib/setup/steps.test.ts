import { describe, expect, it } from 'vitest';
import { adjacentSetupStep, parseSetupStep, setupStepPath, setupStepStates } from './steps';

describe('setup steps', () => {
	it('parses the URL, falling back to where to resume', () => {
		expect(parseSetupStep('bezahlung', 'firma')).toBe('bezahlung');
		expect(parseSetupStep('quatsch', 'firma')).toBe('firma');
		expect(parseSetupStep(null, 'logo')).toBe('logo');
	});

	it('knows the neighbours', () => {
		expect(adjacentSetupStep('willkommen', -1)).toBeNull();
		expect(adjacentSetupStep('willkommen', 1)).toBe('firma');
		expect(adjacentSetupStep('loslegen', 1)).toBeNull();
	});

	it('builds links into a step', () => {
		expect(setupStepPath('bezahlung')).toBe('/einrichten?schritt=bezahlung');
	});

	it('takes done and open from the server, the current step wins', () => {
		const states = setupStepStates('firma', {
			steps: [
				{ id: 'willkommen', status: 'done', required: false },
				{ id: 'firma', status: 'open', required: true }
			]
		});
		const status = (id: string) => states.find((s) => s.id === id);
		expect(status('willkommen')?.state).toBe('done');
		expect(status('firma')?.state).toBe('current');
		expect(status('firma')?.required).toBe(true);
		expect(status('logo')?.state).toBe('open');
	});
});
