import { describe, expect, it } from 'vitest';
import {
	adjacentStep,
	basicsIssues,
	detailsIssues,
	parseWizardStep,
	positionsIssues,
	resolveStep,
	stepIssues,
	stepStates,
	type WizardDraft,
	WIZARD_STEPS
} from './wizard';

const draft = (overrides: Partial<WizardDraft> = {}): WizardDraft => ({
	type: 'offer',
	issueDate: '2026-11-09',
	validUntil: '2026-12-09',
	paymentTermsDays: '',
	deliveryDate: '',
	discountPct: '',
	lines: [{ name: 'Beratung' }],
	...overrides
});

const empty = draft({ lines: [] });
const status = (states: ReturnType<typeof stepStates>, id: string) =>
	states.find((s) => s.id === id)?.status;

describe('basicsIssues', () => {
	it('asks for a client and a title', () => {
		expect(basicsIssues({ clientId: '', title: '  ' })).toHaveLength(2);
	});

	it('is satisfied with both', () => {
		expect(basicsIssues({ clientId: 'c1', title: 'Website' })).toEqual([]);
	});

	it('refuses a title longer than the server accepts', () => {
		expect(basicsIssues({ clientId: 'c1', title: 'x'.repeat(201) })).toHaveLength(1);
	});
});

describe('positionsIssues', () => {
	it('needs at least one line', () => {
		expect(positionsIssues([])).toHaveLength(1);
	});

	it('needs a name on every line', () => {
		expect(positionsIssues([{ name: 'A' }, { name: ' ' }])).toHaveLength(1);
	});

	it('accepts named lines', () => {
		expect(positionsIssues([{ name: 'A' }])).toEqual([]);
	});
});

describe('detailsIssues', () => {
	it('requires the date of the document', () => {
		expect(detailsIssues(draft({ issueDate: '' }))).toHaveLength(1);
	});

	it('requires the validity of an offer only', () => {
		expect(detailsIssues(draft({ validUntil: '' }))).toHaveLength(1);
		expect(
			detailsIssues(draft({ type: 'invoice', validUntil: '', paymentTermsDays: '30' }))
		).toEqual([]);
	});

	it('requires valid payment terms on an invoice', () => {
		expect(detailsIssues(draft({ type: 'invoice', paymentTermsDays: '400' }))).toHaveLength(1);
	});

	it('requires the delivery date on a delivery note', () => {
		expect(detailsIssues(draft({ type: 'delivery_note' }))).toHaveLength(1);
		expect(detailsIssues(draft({ type: 'delivery_note', deliveryDate: '2026-11-10' }))).toEqual([]);
	});

	it('checks the document discount, also with a decimal comma', () => {
		expect(detailsIssues(draft({ discountPct: '2,5' }))).toEqual([]);
		expect(detailsIssues(draft({ discountPct: '101' }))).toHaveLength(1);
		expect(detailsIssues(draft({ discountPct: 'viel' }))).toHaveLength(1);
		expect(detailsIssues(draft({ discountPct: '1.234' }))).toHaveLength(1);
	});

	it('ignores a discount on a delivery note, which has no prices', () => {
		expect(
			detailsIssues(draft({ type: 'delivery_note', deliveryDate: '2026-11-10', discountPct: 'x' }))
		).toEqual([]);
	});
});

describe('stepIssues', () => {
	it('never blocks the basics of an existing draft or the preview', () => {
		expect(stepIssues('grundlagen', empty)).toEqual([]);
		expect(stepIssues('vorschau', empty)).toEqual([]);
	});

	it('uses the rules of each step', () => {
		expect(stepIssues('positionen', empty)).toHaveLength(1);
		expect(stepIssues('details', draft({ issueDate: '' }))).toHaveLength(1);
	});
});

describe('parseWizardStep', () => {
	it('reads a known step', () => {
		expect(parseWizardStep('details')).toBe('details');
	});

	it('opens the positions for anything else', () => {
		expect(parseWizardStep(null)).toBe('positionen');
		expect(parseWizardStep('irgendwas')).toBe('positionen');
	});
});

describe('resolveStep', () => {
	it('keeps a step that is reachable', () => {
		expect(resolveStep('vorschau', draft())).toBe('vorschau');
	});

	it('falls back to the first step with something missing', () => {
		expect(resolveStep('vorschau', empty)).toBe('positionen');
		expect(resolveStep('vorschau', draft({ issueDate: '' }))).toBe('details');
	});

	it('always allows going back', () => {
		expect(resolveStep('grundlagen', empty)).toBe('grundlagen');
	});
});

describe('adjacentStep', () => {
	it('walks the steps in order', () => {
		expect(adjacentStep('positionen', 1)).toBe('details');
		expect(adjacentStep('positionen', -1)).toBe('grundlagen');
	});

	it('stops at both ends', () => {
		expect(adjacentStep('grundlagen', -1)).toBeNull();
		expect(adjacentStep('vorschau', 1)).toBeNull();
	});
});

describe('stepStates', () => {
	it('returns one state per step, in order', () => {
		expect(stepStates('positionen', draft()).map((s) => s.id)).toEqual(
			WIZARD_STEPS.map((s) => s.id)
		);
	});

	it('locks everything after the basics while no draft exists', () => {
		const states = stepStates('grundlagen', null);
		expect(status(states, 'grundlagen')).toBe('current');
		expect(status(states, 'positionen')).toBe('locked');
		expect(status(states, 'vorschau')).toBe('locked');
	});

	it('marks earlier finished steps as done', () => {
		const states = stepStates('details', draft());
		expect(status(states, 'grundlagen')).toBe('done');
		expect(status(states, 'positionen')).toBe('done');
		expect(status(states, 'details')).toBe('current');
		expect(status(states, 'vorschau')).toBe('open');
	});

	it('locks what lies behind a step with something missing', () => {
		const states = stepStates('positionen', empty);
		expect(status(states, 'details')).toBe('locked');
		expect(status(states, 'vorschau')).toBe('locked');
	});

	it('keeps later steps open when going back from a finished draft', () => {
		const states = stepStates('grundlagen', draft());
		expect(status(states, 'positionen')).toBe('open');
		expect(status(states, 'vorschau')).toBe('open');
	});

	it('does not call an earlier step done while it has something missing', () => {
		expect(status(stepStates('grundlagen', empty), 'positionen')).toBe('open');
		expect(status(stepStates('details', draft({ lines: [{ name: '' }] })), 'positionen')).toBe(
			'open'
		);
	});
});
