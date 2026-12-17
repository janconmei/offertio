import { z } from 'zod';
import { IsoDateTimeSchema } from '../shared/schemas';
import type { TextTemplateKind } from '../crosscutting/text-template';
import type { Member, Organisation } from '../entities/organisation';
import { isValidIban } from '../swiss/iban';

/**
 * What is still missing before an organisation can issue documents. The single
 * source of truth for the setup wizard, the dashboard checklist and the hint when
 * finalizing fails: each requirement knows its wizard step and its German texts.
 */
export const SETUP_STEP_IDS = [
	'willkommen',
	'firma',
	'logo',
	'bezahlung',
	'mwst',
	'texte',
	'loslegen'
] as const;
export type SetupStepId = (typeof SETUP_STEP_IDS)[number];
export const SetupStepIdSchema = z.enum(SETUP_STEP_IDS);

export const SETUP_ITEM_IDS = ['company', 'email', 'address', 'iban', 'vat'] as const;
export type SetupItemId = (typeof SETUP_ITEM_IDS)[number];

type OrganisationSetupFields = Pick<
	Organisation,
	| 'name'
	| 'street'
	| 'postalCode'
	| 'city'
	| 'email'
	| 'iban'
	| 'vatLiable'
	| 'vatNumber'
	| 'vatMethod'
	| 'logoFileId'
	| 'onboardingCompletedAt'
>;
type FinalizeFields = Pick<
	Organisation,
	'name' | 'street' | 'postalCode' | 'city' | 'email' | 'iban'
>;

/** Stand-ins written by the migration; a real sender has something else. */
const MIGRATION_ADDRESS_PLACEHOLDER = '-';
const MIGRATION_EMAIL_PLACEHOLDER = 'unbekannt@example.invalid';

interface Requirement {
	id: SetupItemId;
	step: Extract<SetupStepId, 'firma' | 'bezahlung' | 'mwst'>;
	label: string;
	/** Which finalize this requirement gates; `never` keeps it on the checklist only. */
	blocks: 'always' | 'invoice' | 'never';
	/** Only applies under this condition; everything else is optional and not listed. */
	applies?: (org: OrganisationSetupFields) => boolean;
	/** German, one per missing field. Empty means finalizing is not blocked by it. */
	problems: (org: FinalizeFields) => string[];
	/** Done for the checklist; stricter than `problems` where stand-ins exist. */
	isDone?: (org: OrganisationSetupFields) => boolean;
}

const REQUIREMENTS: Requirement[] = [
	{
		id: 'company',
		step: 'firma',
		label: 'Firmenname',
		blocks: 'always',
		problems: (org) => (org.name.trim() ? [] : ['Firmenname fehlt']),
		// Signup falls back to the e-mail address as the name.
		isDone: (org) => org.name.trim() !== '' && org.name.trim() !== org.email.trim()
	},
	{
		id: 'email',
		step: 'firma',
		label: 'E-Mail',
		blocks: 'always',
		problems: (org) => (org.email ? [] : ['E-Mail fehlt']),
		isDone: (org) => org.email !== '' && org.email !== MIGRATION_EMAIL_PLACEHOLDER
	},
	{
		id: 'address',
		step: 'firma',
		label: 'Adresse',
		blocks: 'always',
		problems: (org) =>
			[
				!org.street.trim() && 'Strasse fehlt',
				!org.postalCode.trim() && 'PLZ fehlt',
				!org.city.trim() && 'Ort fehlt'
			].filter((text): text is string => typeof text === 'string'),
		isDone: (org) =>
			[org.street, org.postalCode, org.city].every(
				(value) => value.trim() !== '' && value.trim() !== MIGRATION_ADDRESS_PLACEHOLDER
			)
	},
	{
		id: 'iban',
		step: 'bezahlung',
		label: 'IBAN',
		blocks: 'invoice',
		problems: (org) => {
			if (!org.iban) return ['IBAN fehlt'];
			return isValidIban(org.iban) ? [] : ['IBAN ungültig'];
		}
	},
	{
		id: 'vat',
		step: 'mwst',
		label: 'MWST-Angaben',
		blocks: 'never',
		applies: (org) => org.vatLiable,
		problems: () => [],
		isDone: (org) => Boolean(org.vatNumber && org.vatMethod)
	}
];

export const SetupItemSchema = z.object({
	id: z.enum(SETUP_ITEM_IDS),
	step: SetupStepIdSchema,
	label: z.string(),
	done: z.boolean()
});
export type SetupItem = z.infer<typeof SetupItemSchema>;

export const SetupStepStatusSchema = z.object({
	id: SetupStepIdSchema,
	status: z.enum(['done', 'open']),
	required: z.boolean()
});
export type SetupStepStatus = z.infer<typeof SetupStepStatusSchema>;

export const SetupProgressSchema = z.object({
	items: z.array(SetupItemSchema),
	done: z.number().int(),
	total: z.number().int(),
	complete: z.boolean(),
	steps: z.array(SetupStepStatusSchema),
	resumeStep: SetupStepIdSchema,
	/** False for plain members: they cannot change the organisation, so they never see the wizard. */
	canEdit: z.boolean(),
	/** True while the wizard should still appear on its own once. */
	autoShow: z.boolean(),
	onboardingCompletedAt: IsoDateTimeSchema.nullable()
});
export type SetupProgress = z.infer<typeof SetupProgressSchema>;

export function setupProgress(
	organisation: OrganisationSetupFields,
	member: Pick<Member, 'role' | 'firstName' | 'lastName'>,
	options: { textTemplateKinds?: readonly TextTemplateKind[] } = {}
): SetupProgress {
	const items = REQUIREMENTS.filter(
		(requirement) => !requirement.applies || requirement.applies(organisation)
	).map((requirement) => ({
		id: requirement.id,
		step: requirement.step,
		label: requirement.label,
		done: (requirement.isDone ?? ((org) => requirement.problems(org).length === 0))(organisation)
	}));
	const missing = items.filter((item) => !item.done);
	const requiredSteps = new Set<SetupStepId>(items.map((item) => item.step));
	const missingSteps = new Set<SetupStepId>(missing.map((item) => item.step));
	const hasName = Boolean(member.firstName?.trim() || member.lastName?.trim());

	const stepDone: Record<SetupStepId, boolean> = {
		willkommen: hasName,
		firma: !missingSteps.has('firma'),
		logo: organisation.logoFileId !== null,
		bezahlung: !missingSteps.has('bezahlung'),
		mwst: !missingSteps.has('mwst'),
		texte: (options.textTemplateKinds ?? []).length > 0,
		loslegen: false
	};

	const canEdit = member.role !== 'member';
	const finished = organisation.onboardingCompletedAt !== null;

	return {
		items,
		done: items.length - missing.length,
		total: items.length,
		complete: missing.length === 0,
		steps: SETUP_STEP_IDS.map((id) => ({
			id,
			status: stepDone[id] ? 'done' : 'open',
			required: requiredSteps.has(id)
		})),
		resumeStep: finished ? 'willkommen' : resumeStep(hasName, missing),
		canEdit,
		autoShow: !finished && canEdit,
		onboardingCompletedAt: organisation.onboardingCompletedAt
	};
}

function resumeStep(hasName: boolean, missing: readonly SetupItem[]): SetupStepId {
	const firstMissing = missing[0];
	if (!firstMissing) return 'loslegen';
	const startedAnything = hasName || !missing.some((item) => item.id === 'address');
	return startedAnything ? firstMissing.step : 'willkommen';
}

/**
 * What is still missing before documents can be finalized (German, user-facing).
 * Every document prints the sender address; invoices also need the IBAN.
 */
export function organisationProblems(
	org: FinalizeFields,
	options: { forInvoice: boolean }
): string[] {
	return REQUIREMENTS.filter((requirement) => gates(requirement, options)).flatMap((requirement) =>
		requirement.problems(org)
	);
}

/** The wizard step that fixes the first gap blocking this finalize, for a hint; null when none. */
export function finalizeSetupStep(
	org: FinalizeFields,
	options: { forInvoice: boolean }
): SetupStepId | null {
	return (
		REQUIREMENTS.find(
			(requirement) => gates(requirement, options) && requirement.problems(org).length > 0
		)?.step ?? null
	);
}

function gates(requirement: Requirement, options: { forInvoice: boolean }): boolean {
	return (
		requirement.blocks === 'always' || (requirement.blocks === 'invoice' && options.forInvoice)
	);
}
