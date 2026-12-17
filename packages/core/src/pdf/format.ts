import { isoDateParts, type IsoDate } from '../shared/dates';
import { formatChf, formatRappen, type Rappen } from '../shared/money';
import type { Unit } from '../entities/base';
import type { ClientSnapshot, SenderSnapshot } from '../documents/snapshots';

/** "27.01.2026" */
export function formatPdfDate(date: IsoDate): string {
	const { year, month, day } = isoDateParts(date);
	return `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}.${year}`;
}

export const UNIT_LABELS_DE: Record<Unit, string> = {
	piece: 'Stk',
	hour: 'Std',
	day: 'Tage',
	flat: 'Pauschal',
	km: 'km',
	m2: 'm²',
	m3: 'm³',
	kg: 'kg'
};

/** "10 Stk", "5.5 Std"; integers without decimals, otherwise up to two. */
export function formatQuantity(quantity: number, unit: Unit): string {
	return `${formatQuantityNumber(quantity)} ${UNIT_LABELS_DE[unit]}`;
}

/** Integers plain, decimals with up to two places; thousands grouped Swiss style. */
export function formatQuantityNumber(quantity: number): string {
	const negative = quantity < 0;
	const abs = Math.abs(quantity);
	const [whole, fraction] = (
		Number.isInteger(abs) ? String(abs) : abs.toFixed(2).replace(/0$/, '')
	).split('.');
	const grouped = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, '’');
	return `${negative ? '-' : ''}${grouped}${fraction ? `.${fraction}` : ''}`;
}

export function formatVatRate(rate: number): string {
	return `${rate}%`;
}

export function formatPercent(percentage: number): string {
	return `${percentage}%`;
}

/** Money as the PDF prints it: "CHF 1’234.50" and "1’234.50". */
export const formatMoney = formatChf;
export const formatAmount: (amount: Rappen) => string = formatRappen;

/** Address block lines; an empty street is skipped so the block never shows a blank line. */
export function formatAddressLines(
	address: { street: string | null; postalCode: string; city: string },
	name?: string | null
): string[] {
	const lines: string[] = [];
	if (name) lines.push(name);
	if (address.street && address.street.trim() !== '') lines.push(address.street.trim());
	lines.push(`${address.postalCode} ${address.city}`.trim());
	return lines;
}

export function senderAddressLines(sender: SenderSnapshot): string[] {
	return formatAddressLines(sender);
}

/** Name and address only; the contact person is kept for e-mails, not printed (parity). */
export function clientAddressLines(client: ClientSnapshot): string[] {
	return formatAddressLines(client, client.name);
}
