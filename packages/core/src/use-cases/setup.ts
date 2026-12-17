import { toIsoDateTime } from '../shared/dates';
import { domainError, err, ok, type Result } from '../shared/result';
import type { Organisation } from '../entities/organisation';
import type { Scope, UseCaseContext } from '../ports';
import { renderDocumentPdf } from '../pdf';
import { setupProgress, type SetupProgress } from '../setup/progress';
import { SETUP_TEXT_KINDS, SETUP_TEXT_SUGGESTIONS_DE } from '../setup/text-suggestions';
import { buildSampleDocument } from '../setup/sample-document';
import { loadLogo } from './documents/render-pdf';

export interface SetupView {
	progress: SetupProgress;
	/** Prefilled into the wizard's texts step; never stored until the user continues. */
	suggestions: Record<(typeof SETUP_TEXT_KINDS)[number], string>;
}

/** Read-only: the single answer to "what is still missing" for wizard and dashboard. */
export async function getSetupProgress(
	ctx: UseCaseContext,
	scope: Scope
): Promise<Result<SetupView>> {
	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));
	const member = await ctx.repos.members.findById(scope, scope.memberId);
	if (!member) return err(domainError('not_found', 'Member not found'));
	const templates = await ctx.repos.textTemplates.list(scope);
	return ok({
		progress: setupProgress(organisation, member, {
			textTemplateKinds: templates.filter((t) => t.body.trim() !== '').map((t) => t.kind)
		}),
		suggestions: SETUP_TEXT_SUGGESTIONS_DE
	});
}

/** Finishing or skipping the wizard. Idempotent; the timestamp is never cleared. */
export async function completeOnboarding(
	ctx: UseCaseContext,
	scope: Scope
): Promise<Result<Organisation>> {
	const member = await ctx.repos.members.findById(scope, scope.memberId);
	if (!member || member.role === 'member') {
		return err(domainError('forbidden', 'Only owners and admins change organisation settings'));
	}
	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));
	if (organisation.onboardingCompletedAt !== null) return ok(organisation);
	const stamped: Organisation = {
		...organisation,
		onboardingCompletedAt: toIsoDateTime(ctx.clock.now()),
		updatedAt: toIsoDateTime(ctx.clock.now())
	};
	await ctx.repos.organisations.update(stamped);
	return ok(stamped);
}

/**
 * The wizard's preview: a real PDF from the data just saved. Allocates no number and
 * stores nothing, so calling it per keystroke batch costs only the render.
 */
export async function sampleDocumentPdf(
	ctx: UseCaseContext,
	scope: Scope
): Promise<Result<Uint8Array>> {
	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));
	const [member, sequence, templates] = await Promise.all([
		ctx.repos.members.findById(scope, scope.memberId),
		ctx.repos.numberSequences.findByType(scope, 'invoice'),
		ctx.repos.textTemplates.list(scope)
	]);
	const sample = buildSampleDocument({
		organisation,
		member,
		sequence,
		templates,
		today: ctx.clock.today()
	});
	return renderDocumentPdf({
		...sample,
		logo: await loadLogo(ctx, scope, organisation.logoFileId)
	});
}
