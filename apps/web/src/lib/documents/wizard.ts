import type { ApiDocument } from '$lib/api/types';
import { validPaymentTerms } from './draft-payload';

/**
 * The guided flow for a new document. The first step creates the Vorgang and the
 * draft, so everything after it autosaves like the direct editor.
 */
export const WIZARD_STEPS = [
	{ id: 'grundlagen', label: 'Grundlagen' },
	{ id: 'positionen', label: 'Positionen' },
	{ id: 'details', label: 'Details' },
	{ id: 'vorschau', label: 'Vorschau' }
] as const;

export type WizardStepId = (typeof WIZARD_STEPS)[number]['id'];
export type WizardStepStatus = 'done' | 'current' | 'open' | 'locked';

/** The parts of a draft the steps check, as typed into the form. */
export interface WizardDraft {
	type: ApiDocument['type'];
	issueDate: string;
	validUntil: string;
	paymentTermsDays: string;
	deliveryDate: string;
	discountPct: string;
	lines: { name: string }[];
}

const MAX_TITLE_LENGTH = 200;

export function basicsIssues({ clientId, title }: { clientId: string; title: string }): string[] {
	const issues: string[] = [];
	if (!clientId) issues.push('Bitte einen Kunden wählen oder neu anlegen.');
	if (!title.trim()) issues.push('Bitte einen Titel eingeben.');
	else if (title.trim().length > MAX_TITLE_LENGTH)
		issues.push(`Der Titel darf höchstens ${MAX_TITLE_LENGTH} Zeichen lang sein.`);
	return issues;
}

export function positionsIssues(lines: { name: string }[]): string[] {
	if (lines.length === 0) return ['Bitte mindestens eine Position erfassen.'];
	if (lines.some((l) => l.name.trim() === ''))
		return ['Bitte jeder Position eine Bezeichnung geben.'];
	return [];
}

const validDiscount = (value: string) =>
	/^\d{1,3}([.,]\d{1,2})?$/.test(value.trim()) && Number(value.replace(',', '.')) <= 100;

export function detailsIssues(draft: WizardDraft): string[] {
	const issues: string[] = [];
	if (!draft.issueDate) issues.push('Bitte das Datum eingeben.');
	if (draft.type === 'offer' && !draft.validUntil)
		issues.push('Bitte eingeben, bis wann die Offerte gültig ist.');
	if (draft.type === 'invoice' && !validPaymentTerms(draft.paymentTermsDays))
		issues.push('Bitte bei der Zahlungsfrist ganze Tage von 0 bis 365 eingeben.');
	if (draft.type === 'delivery_note' && !draft.deliveryDate)
		issues.push('Bitte das Lieferdatum eingeben.');
	if (
		draft.type !== 'delivery_note' &&
		draft.discountPct !== '' &&
		!validDiscount(draft.discountPct)
	)
		issues.push('Bitte beim Rabatt einen Wert von 0 bis 100 eingeben.');
	return issues;
}

/** What still keeps an existing draft from leaving this step. */
export function stepIssues(step: WizardStepId, draft: WizardDraft): string[] {
	if (step === 'positionen') return positionsIssues(draft.lines);
	if (step === 'details') return detailsIssues(draft);
	return [];
}

const indexOf = (step: WizardStepId) => WIZARD_STEPS.findIndex((s) => s.id === step);

export function parseWizardStep(value: string | null): WizardStepId {
	return WIZARD_STEPS.find((s) => s.id === value)?.id ?? 'positionen';
}

export function adjacentStep(step: WizardStepId, delta: 1 | -1): WizardStepId | null {
	return WIZARD_STEPS[indexOf(step) + delta]?.id ?? null;
}

/** Index of the first step that cannot be passed yet; every later one stays locked. */
function firstBlocked(draft: WizardDraft | null): number {
	if (draft === null) return 0;
	const index = WIZARD_STEPS.findIndex((s) => stepIssues(s.id, draft).length > 0);
	return index === -1 ? WIZARD_STEPS.length : index;
}

/** A step from the URL may no longer be reachable; the flow then opens where something is missing. */
export function resolveStep(requested: WizardStepId, draft: WizardDraft): WizardStepId {
	const blocked = firstBlocked(draft);
	return indexOf(requested) <= blocked ? requested : WIZARD_STEPS[blocked]!.id;
}

export function stepStates(
	current: WizardStepId,
	draft: WizardDraft | null
): { id: WizardStepId; label: string; status: WizardStepStatus }[] {
	const blocked = firstBlocked(draft);
	const currentIndex = indexOf(current);
	return WIZARD_STEPS.map((step, index) => {
		const missing = draft !== null && stepIssues(step.id, draft).length > 0;
		let status: WizardStepStatus = 'open';
		if (index === currentIndex) status = 'current';
		else if (index > blocked) status = 'locked';
		else if (index < currentIndex && !missing) status = 'done';
		return { ...step, status };
	});
}
