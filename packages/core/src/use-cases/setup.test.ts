import { describe, expect, it } from 'vitest';
import { toIsoDateTime } from '../shared/dates';
import { fixedClock } from '../ports/defaults';
import { unwrap } from '../shared/result';
import {
	seedOrganisation,
	testClientInput,
	testMember,
	testOrganisation,
	testScope
} from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { rappen } from '../shared/money';
import { createClient } from './clients';
import { createPipeline } from './pipelines';
import { createDocument } from './documents/create-document';
import { finalizeDocument } from './documents/finalize-document';
import { completeOnboarding, getSetupProgress, sampleDocumentPdf } from './setup';

const scope = testScope();
const clock = fixedClock('2026-03-01T10:00:00Z');

function setup(overrides: Parameters<typeof testOrganisation>[0] = {}, member = testMember()) {
	const ctx = testContext({ clock });
	seedOrganisation(ctx, testOrganisation(overrides));
	ctx.repos.seedMember(member);
	return ctx;
}

describe('completeOnboarding', () => {
	it('stamps the organisation', async () => {
		const ctx = setup();
		const organisation = unwrap(await completeOnboarding(ctx, scope));
		expect(organisation.onboardingCompletedAt).toBe('2026-03-01T10:00:00.000Z');
	});

	it('keeps the first timestamp when called again', async () => {
		const ctx = setup({ onboardingCompletedAt: toIsoDateTime(new Date('2026-01-02T00:00:00Z')) });
		const organisation = unwrap(await completeOnboarding(ctx, scope));
		expect(organisation.onboardingCompletedAt).toBe('2026-01-02T00:00:00.000Z');
	});

	it('refuses plain members', async () => {
		const ctx = setup({}, testMember({ role: 'member' }));
		const result = await completeOnboarding(ctx, scope);
		expect(result.ok).toBe(false);
	});
});

describe('getSetupProgress', () => {
	it('uses the core progress with the stored templates and suggests texts', async () => {
		const ctx = setup({ iban: null, ibanKind: null });
		await ctx.repos.textTemplates.save(scope, {
			id: ctx.ids.next(),
			organisationId: scope.organisationId,
			createdAt: toIsoDateTime(new Date('2026-01-01T00:00:00Z')),
			updatedAt: toIsoDateTime(new Date('2026-01-01T00:00:00Z')),
			kind: 'intro',
			language: 'de',
			name: null,
			body: 'Hallo'
		});
		const { progress, suggestions } = unwrap(await getSetupProgress(ctx, scope));
		expect(progress.items.find((i) => i.id === 'iban')?.done).toBe(false);
		expect(progress.steps.find((s) => s.id === 'texte')?.status).toBe('done');
		expect(suggestions.intro).toContain('Vielen Dank');
	});
});

describe('sampleDocumentPdf', () => {
	it('renders a PDF and stores nothing', async () => {
		const ctx = setup();
		const putsBefore = ctx.files.puts;
		const bytes = unwrap(await sampleDocumentPdf(ctx, scope));
		expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
		expect(ctx.files.puts).toBe(putsBefore);
		expect((await ctx.repos.numberSequences.findByType(scope, 'invoice'))?.nextValue).toBe(1);
	});
});

describe('finalize failure', () => {
	it('names the wizard step that fixes it', async () => {
		const ctx = setup({ iban: null, ibanKind: null });
		const client = unwrap(await createClient(ctx, scope, testClientInput()));
		const pipeline = unwrap(
			await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' })
		);
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines: [{ name: 'Arbeit', quantity: 1, unit: 'hour', unitPrice: rappen(10000) }],
				paymentTermsDays: 0
			})
		);
		const result = await finalizeDocument(ctx, scope, { documentId: created.document.id });
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.details).toMatchObject({
			problems: ['IBAN fehlt'],
			setupStep: 'bezahlung'
		});
	});
});
