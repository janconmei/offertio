import type { ApiDocument } from '$lib/api/types';
import { parseChf } from '$lib/format';

/** What the draft form holds: everything as typed, in the form fields' own strings. */
export interface DraftFields {
	type: ApiDocument['type'];
	issueDate: string;
	validUntil: string;
	paymentTermsDays: string;
	deliveryDate: string;
	intro: string;
	notes: string;
	terms: string;
	discountPct: string;
	discountName: string;
	lines: {
		id: string | null;
		name: string;
		description: string;
		quantity: string;
		unit: string;
		unitPrice: string;
		discountPct: string;
		vatRate: string;
		catalogItemId: string | null;
		projectId: string | null;
	}[];
}

const decimal = (value: string) => Number(value.replace(/[’'\s]/g, '').replace(',', '.'));

export const validPaymentTerms = (value: string) =>
	/^\d+$/.test(value.trim()) && Number(value) <= 365;

/** Every line is sent; a line without a name would be dropped by the server and take its billed time with it. */
function linePayload(fields: DraftFields, priced: boolean, withVat: boolean) {
	return fields.lines.map((l) => ({
		...(l.id ? { id: l.id } : {}),
		name: l.name.replace(/\s*\n\s*/g, ' ').trim(),
		description: l.description.trim() || null,
		quantity: Math.round((decimal(l.quantity) || 0) * 100) / 100,
		unit: l.unit,
		...(priced ? { unitPrice: parseChf(l.unitPrice) ?? 0 } : {}),
		...(priced && l.discountPct !== '' && !Number.isNaN(decimal(l.discountPct))
			? { discountPct: decimal(l.discountPct) }
			: {}),
		...(withVat ? { vatRate: Number(l.vatRate) } : {}),
		catalogItemId: l.catalogItemId,
		projectId: l.projectId
	}));
}

/** The body of PATCH /documents/{id}. */
export function draftPayload(
	fields: DraftFields,
	{ priced, withVat }: { priced: boolean; withVat: boolean }
) {
	const pct = fields.discountPct === '' ? null : Number(fields.discountPct.replace(',', '.'));
	return {
		issueDate: fields.issueDate,
		intro: fields.intro.trim() || null,
		notes: fields.notes.trim() || null,
		terms: fields.terms.trim() || null,
		...(priced ? { discountPct: pct, discountName: fields.discountName.trim() || null } : {}),
		...(fields.type === 'offer' && fields.validUntil ? { validUntil: fields.validUntil } : {}),
		// An invalid or emptied field keeps the stored term instead of saving 0 days.
		...(fields.type === 'invoice' && validPaymentTerms(fields.paymentTermsDays)
			? { paymentTermsDays: Number(fields.paymentTermsDays) }
			: {}),
		...(fields.type === 'delivery_note' && fields.deliveryDate
			? { deliveryDate: fields.deliveryDate }
			: {}),
		lines: linePayload(fields, priced, withVat)
	};
}
