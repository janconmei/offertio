import { SwissQRBill } from 'swissqrbill/pdf';
import type { Data } from 'swissqrbill/types';
import { isoDateYear, type IsoDate } from '../shared/dates';
import { domainError, err, ok, type Result } from '../shared/result';
import type { Rappen } from '../shared/money';
import { isQrIban, isValidIban } from '../swiss/iban';
import {
	createQrReference,
	isValidQrReference,
	isValidScorReference,
	type QrReferenceType
} from '../swiss/qr-reference';
import type { Invoice } from '../documents/document';
import { qrCreditorName, type ClientSnapshot, type SenderSnapshot } from '../documents/snapshots';
import type { Pdf } from './base';

export interface ResolvedReference {
	type: QrReferenceType;
	reference: string | null;
	/** True when the stored reference could not be used and a QRR was derived (migrated NON invoices). */
	derived: boolean;
}

/**
 * The reference the QR-bill may carry for this account (Invariante 7, enforced by
 * swissqrbill): a QR-IBAN needs a QRR, a plain IBAN takes SCOR or none.
 * Migrated invoices carry NON with a legacy string; on a QR-IBAN their reminders get
 * a QRR derived from issue year and the digits of the number (docs/decisions.md, 8).
 */
export function resolveQrReference(
	invoice: Pick<Invoice, 'number' | 'issueDate' | 'qrReferenceType' | 'qrReference'>,
	iban: string
): Result<ResolvedReference> {
	const qrIban = isQrIban(iban);
	const stored = invoice.qrReference;
	if (qrIban) {
		if (invoice.qrReferenceType === 'QRR' && stored && isValidQrReference(stored)) {
			return ok({ type: 'QRR', reference: stored, derived: false });
		}
		const derived = derivedQrReference(invoice.number, invoice.issueDate);
		if (derived) return ok({ type: 'QRR', reference: derived, derived: true });
		return err(
			domainError('precondition_failed', 'Unvollständige Daten für QR-Rechnung', {
				problems: ['QR-IBAN ohne gültige QR-Referenz; Rechnungsnummer enthält keine Ziffern']
			})
		);
	}
	if (invoice.qrReferenceType === 'SCOR' && stored && isValidScorReference(stored)) {
		return ok({ type: 'SCOR', reference: stored, derived: false });
	}
	// Plain IBAN with QRR or a legacy value: no reference, the message carries the number.
	return ok({ type: 'NON', reference: null, derived: invoice.qrReferenceType !== 'NON' });
}

/** Year plus the trailing digits of the number, zero-padded, as a 27-digit QRR. */
export function derivedQrReference(number: string | null, issueDate: IsoDate): string | null {
	const digits = (number ?? '').match(/\d+/g)?.join('') ?? '';
	if (digits === '') return null;
	const body = `${isoDateYear(issueDate)}${digits.slice(-20).padStart(20, '0')}`;
	return createQrReference(body.slice(-26));
}

/**
 * Data for the Swiss QR-bill (SIX Implementation Guidelines). Everything comes from
 * the frozen document: creditor from the sender snapshot, debtor from the client
 * snapshot. A debtor without street is left empty so the payer can fill it in by hand.
 */
export function buildQrBillData(
	invoice: Pick<Invoice, 'number' | 'issueDate' | 'qrReferenceType' | 'qrReference' | 'currency'>,
	sender: SenderSnapshot,
	client: ClientSnapshot,
	amount: Rappen,
	message?: string
): Result<Data> {
	const problems = qrBillProblems(sender);
	if (problems.length > 0) {
		return err(
			domainError('precondition_failed', 'Unvollständige Daten für QR-Rechnung', { problems })
		);
	}
	const reference = resolveQrReference(invoice, sender.iban ?? '');
	if (!reference.ok) return reference;
	const data: Data = {
		currency: invoice.currency,
		amount: amount / 100,
		creditor: {
			name: truncate(qrCreditorName(sender), 70),
			address: truncate(sender.street, 70),
			zip: sender.postalCode,
			city: truncate(sender.city, 35),
			country: sender.country,
			account: sender.iban ?? ''
		},
		message: truncate(message ?? `Rechnung ${invoice.number ?? ''}`.trim(), 140)
	};
	if (client.street) {
		data.debtor = {
			name: truncate(client.name, 70),
			address: truncate(client.street, 70),
			zip: client.postalCode,
			city: truncate(client.city, 35),
			country: client.country
		};
	}
	if (reference.value.reference) data.reference = reference.value.reference;
	return ok(data);
}

/** German, user-facing: what must be fixed in the organisation before a QR-bill can be printed. */
export function qrBillProblems(sender: SenderSnapshot): string[] {
	const problems: string[] = [];
	if (!sender.name.trim()) problems.push('Firmenname fehlt');
	if (!sender.street.trim()) problems.push('Strasse fehlt');
	if (!sender.postalCode.trim()) problems.push('PLZ fehlt');
	if (!sender.city.trim()) problems.push('Ort fehlt');
	if (!sender.iban) problems.push('IBAN fehlt');
	else if (!isValidIban(sender.iban)) problems.push('IBAN ungültig');
	return problems;
}

/** Draws the payment part at the bottom of the current page; library errors become a Result. */
export function attachQrBill(doc: Pdf, data: Data): Result<void> {
	try {
		new SwissQRBill(data, { language: 'DE', outlines: true, scissors: true }).attachTo(doc);
		return ok(undefined);
	} catch (error) {
		return err(
			domainError('precondition_failed', 'QR-Rechnung konnte nicht erzeugt werden', {
				problems: [error instanceof Error ? error.message : String(error)]
			})
		);
	}
}

function truncate(value: string, max: number): string {
	return [...value].slice(0, max).join('');
}
