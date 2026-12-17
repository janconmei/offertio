import { addDays, isoDateYear, type IsoDate } from '../shared/dates';
import type { Language } from '../shared/schemas';
import type { Client } from '../entities/client';
import type { Organisation } from '../entities/organisation';
import type { IbanKind } from '../swiss/iban';
import {
	createQrReference,
	createScorReference,
	type QrReferenceType
} from '../swiss/qr-reference';

export const OFFER_VALIDITY_DAYS = 30;

export function defaultValidUntil(issueDate: IsoDate): IsoDate {
	return addDays(issueDate, OFFER_VALIDITY_DAYS);
}

export function dueDateFor(issueDate: IsoDate, paymentTermsDays: number): IsoDate {
	return addDays(issueDate, paymentTermsDays);
}

/** Client default, else organisation default. */
export function resolvePaymentTermsDays(
	organisation: Pick<Organisation, 'defaultPaymentTermsDays'>,
	client: Pick<Client, 'defaultPaymentTermsDays'> | null
): number {
	return client?.defaultPaymentTermsDays ?? organisation.defaultPaymentTermsDays;
}

export function resolveDocumentLanguage(
	organisation: Pick<Organisation, 'language'>,
	client: Pick<Client, 'language'> | null
): Language {
	return client?.language ?? organisation.language;
}

export interface PaymentReference {
	type: QrReferenceType;
	reference: string | null;
}

/**
 * Invariante 7: the reference type follows the IBAN kind. Both bodies are built
 * from issue year and sequence counter (digits only), so they are unique per
 * organisation regardless of how long the number prefix is and can be matched
 * back to the invoice from a bank statement.
 * QRR: 27 digits. SCOR: RF + check + the same 14 digits.
 */
export function paymentReferenceFor(
	ibanKind: IbanKind | null,
	invoice: { issueDate: IsoDate; sequenceValue: number }
): PaymentReference {
	if (ibanKind === null) return { type: 'NON', reference: null };
	const body = `${isoDateYear(invoice.issueDate)}${String(invoice.sequenceValue).padStart(10, '0')}`;
	if (ibanKind === 'qr_iban') return { type: 'QRR', reference: createQrReference(body) };
	return { type: 'SCOR', reference: createScorReference(body) };
}
