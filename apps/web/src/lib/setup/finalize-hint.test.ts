import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '$lib/api/client';

const { toastError, goto } = vi.hoisted(() => ({ toastError: vi.fn(), goto: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { error: toastError } }));
vi.mock('$app/navigation', () => ({ goto }));

const { setupStepOfError, showFinalizeError } = await import('./finalize-hint');

const failure = (details: Record<string, unknown>) =>
	new ApiError(409, { code: 'precondition_failed', message: 'x', details });

describe('setupStepOfError', () => {
	it('reads the step the finalize failure names', () => {
		expect(setupStepOfError(failure({ setupStep: 'bezahlung' }))).toBe('bezahlung');
	});

	it('is null for anything else', () => {
		expect(setupStepOfError(failure({}))).toBeNull();
		expect(setupStepOfError(new Error('net'))).toBeNull();
	});
});

describe('showFinalizeError', () => {
	it('adds a link to the matching wizard step', () => {
		showFinalizeError(failure({ problems: ['IBAN fehlt'], setupStep: 'bezahlung' }), 'Fehler');
		expect(toastError).toHaveBeenCalledWith(
			'IBAN fehlt',
			expect.objectContaining({ action: expect.objectContaining({ label: 'Jetzt ergänzen' }) })
		);
		toastError.mock.calls[0]![1].action.onClick();
		expect(goto).toHaveBeenCalledWith('/einrichten?schritt=bezahlung');
	});

	it('falls back to the plain message otherwise', () => {
		toastError.mockClear();
		showFinalizeError(new Error('net'), 'Finalisieren fehlgeschlagen');
		expect(toastError).toHaveBeenCalledWith('Finalisieren fehlgeschlagen');
	});
});
