import { describe, expect, it } from 'vitest';
import { toIsoDateTime } from '../shared/dates';
import { testMember, testOrganisation } from '../testing/fixtures';
import { finalizeSetupStep, organisationProblems, setupProgress } from './progress';

const empty = {
	name: 'neu@example.ch',
	street: '',
	postalCode: '',
	city: '',
	email: 'neu@example.ch',
	iban: null,
	ibanKind: null
};
const newcomer = testMember({ firstName: null, lastName: null });

describe('setupProgress', () => {
	it('names exactly the required items for a brand-new account', () => {
		const progress = setupProgress(testOrganisation(empty), newcomer);
		expect(progress.items.map((i) => i.id)).toEqual(['company', 'email', 'address', 'iban']);
		// The e-mail from signup counts as done, the placeholder company name does not.
		expect(progress.items.map((i) => i.done)).toEqual([false, true, false, false]);
		expect(progress.done).toBe(1);
		expect(progress.total).toBe(4);
		expect(progress.complete).toBe(false);
	});

	it('never lists optional things as items', () => {
		const progress = setupProgress(testOrganisation({ logoFileId: null, phone: null }), newcomer);
		expect(progress.items.map((i) => i.id)).not.toContain('logo');
		expect(progress.complete).toBe(true);
	});

	it('adds the VAT item only for VAT-liable organisations', () => {
		const liable = testOrganisation({
			vatLiable: true,
			vatNumber: 'CHE-123.456.789 MWST',
			vatMethod: 'effective'
		});
		expect(setupProgress(liable, newcomer).items.map((i) => i.id)).toContain('vat');
		expect(setupProgress(testOrganisation(), newcomer).items.map((i) => i.id)).not.toContain('vat');
	});

	it('treats the placeholders of the migration as missing', () => {
		const migrated = testOrganisation({ street: '-', email: 'unbekannt@example.invalid' });
		const open = setupProgress(migrated, newcomer).items.filter((i) => !i.done);
		expect(open.map((i) => i.id)).toEqual(['email', 'address']);
	});

	it('links every item to its wizard step', () => {
		const items = setupProgress(testOrganisation(empty), newcomer).items;
		expect(Object.fromEntries(items.map((i) => [i.id, i.step]))).toEqual({
			company: 'firma',
			email: 'firma',
			address: 'firma',
			iban: 'bezahlung'
		});
	});

	it('shows the wizard automatically only for organisations that never finished it', () => {
		expect(setupProgress(testOrganisation(empty), newcomer).autoShow).toBe(true);
		const finished = testOrganisation({
			onboardingCompletedAt: toIsoDateTime(new Date('2026-01-01T00:00:00Z'))
		});
		expect(setupProgress(finished, newcomer).autoShow).toBe(false);
	});

	it('never shows the wizard to a member who may not change the organisation', () => {
		const progress = setupProgress(testOrganisation(empty), testMember({ role: 'member' }));
		expect(progress.canEdit).toBe(false);
		expect(progress.autoShow).toBe(false);
	});

	it('marks optional steps open until they hold something', () => {
		const progress = setupProgress(testOrganisation({ logoFileId: null }), newcomer);
		const status = Object.fromEntries(progress.steps.map((s) => [s.id, s.status]));
		expect(status).toMatchObject({ willkommen: 'open', logo: 'open', texte: 'open', mwst: 'done' });
	});

	it('knows the texts step is done once a template exists', () => {
		const progress = setupProgress(testOrganisation(), newcomer, {
			textTemplateKinds: ['intro']
		});
		expect(progress.steps.find((s) => s.id === 'texte')?.status).toBe('done');
	});

	it('marks only steps with a required item as required', () => {
		const required = setupProgress(testOrganisation(empty), newcomer)
			.steps.filter((s) => s.required)
			.map((s) => s.id);
		expect(required).toEqual(['firma', 'bezahlung']);
	});

	it('marks the VAT step required once liable', () => {
		const liable = testOrganisation({
			vatLiable: true,
			vatNumber: 'CHE-123.456.789 MWST',
			vatMethod: 'effective'
		});
		const steps = setupProgress(liable, newcomer).steps;
		expect(steps.find((s) => s.id === 'mwst')?.required).toBe(true);
	});

	it('resumes a fresh account at the welcome step', () => {
		expect(setupProgress(testOrganisation(empty), newcomer).resumeStep).toBe('willkommen');
	});

	it('resumes at the first step with something required missing', () => {
		const started = testOrganisation({
			...empty,
			name: 'Studio',
			street: 'Weg 1',
			postalCode: '8000',
			city: 'Bern'
		});
		expect(
			setupProgress(started, testMember({ firstName: 'Anna', lastName: null })).resumeStep
		).toBe('bezahlung');
	});

	it('resumes at the end when everything required is there', () => {
		expect(setupProgress(testOrganisation(), testMember()).resumeStep).toBe('loslegen');
	});

	it('reopens from the beginning once onboarding is over', () => {
		const finished = testOrganisation({
			onboardingCompletedAt: toIsoDateTime(new Date('2026-01-01T00:00:00Z')),
			iban: null,
			ibanKind: null
		});
		expect(setupProgress(finished, testMember()).resumeStep).toBe('willkommen');
	});
});

describe('organisationProblems', () => {
	it('stays the finalize check: granular texts in a fixed order', () => {
		expect(organisationProblems(testOrganisation(empty), { forInvoice: true })).toEqual([
			'Strasse fehlt',
			'PLZ fehlt',
			'Ort fehlt',
			'IBAN fehlt'
		]);
	});

	it('does not block finalizing for placeholders from signup or migration', () => {
		expect(
			organisationProblems(
				testOrganisation({ street: '-', name: 'x@example.ch', email: 'x@example.ch' }),
				{ forInvoice: false }
			)
		).toEqual([]);
	});

	it('demands the IBAN only for invoices', () => {
		expect(
			organisationProblems(testOrganisation({ iban: null, ibanKind: null }), {
				forInvoice: false
			})
		).toEqual([]);
	});
});

describe('finalizeSetupStep', () => {
	it('points to the first step with a blocking gap', () => {
		expect(
			finalizeSetupStep(testOrganisation({ iban: null, ibanKind: null }), { forInvoice: true })
		).toBe('bezahlung');
		expect(finalizeSetupStep(testOrganisation(empty), { forInvoice: false })).toBe('firma');
	});

	it('is null when nothing blocks', () => {
		expect(finalizeSetupStep(testOrganisation(), { forInvoice: true })).toBeNull();
	});
});
