import type { ApiDocument } from '$lib/api/types';

export interface TotalsRow {
	key: string;
	label: string;
	/** Signed Rappen: every row above the total adds up to it. */
	amount: number;
	tone: 'plain' | 'discount' | 'muted' | 'total';
}

type TotalsSource = Pick<
	ApiDocument,
	| 'type'
	| 'subtotal'
	| 'discountPct'
	| 'discountName'
	| 'discountAmount'
	| 'vatEnabled'
	| 'vatBreakdown'
	| 'vatTotal'
	| 'roundingAmount'
	| 'total'
>;

/** The summary under a document's lines; delivery notes carry no amounts. */
export function documentTotalsRows(document: TotalsSource): TotalsRow[] {
	if (document.type === 'delivery_note') return [];
	const rows: TotalsRow[] = [
		{ key: 'subtotal', label: 'Zwischentotal', amount: document.subtotal, tone: 'plain' }
	];
	if (document.discountAmount !== 0) {
		rows.push({
			key: 'discount',
			label: `${document.discountName || 'Rabatt'} ${document.discountPct ?? ''}%`,
			amount: -document.discountAmount,
			tone: 'discount'
		});
	}
	if (document.vatEnabled) {
		if (document.vatBreakdown.length > 0) {
			for (const entry of document.vatBreakdown) {
				if (entry.amount === 0) continue;
				rows.push({
					key: `vat-${entry.rate}`,
					label: `MWST ${entry.rate}%`,
					amount: entry.amount,
					tone: 'muted'
				});
			}
		} else {
			rows.push({ key: 'vat', label: 'MWST', amount: document.vatTotal, tone: 'muted' });
		}
	}
	if (document.roundingAmount !== 0) {
		rows.push({
			key: 'rounding',
			label: 'Rundung',
			amount: document.roundingAmount,
			tone: 'muted'
		});
	}
	rows.push({
		key: 'total',
		label: document.vatEnabled ? 'Total inkl. MWST' : 'Total',
		amount: document.total,
		tone: 'total'
	});
	return rows;
}
