import { parseChf } from '$lib/format';

interface Searchable {
	name: string;
	description: string | null;
	sku: string | null;
}

/** Every word of the query has to appear in the name, the description or the article number. */
export function filterCatalog<T extends Searchable>(items: readonly T[], query: string): T[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	return items.filter((item) => {
		const haystack = `${item.name} ${item.description ?? ''} ${item.sku ?? ''}`.toLowerCase();
		return words.every((word) => haystack.includes(word));
	});
}

/** Quantity as typed in the picker; null when it cannot be used. */
export function pickerQuantity(input: string): number | null {
	const cleaned = input.trim().replace(',', '.');
	if (cleaned === '') return null;
	const value = Number(cleaned);
	if (!Number.isFinite(value) || value <= 0) return null;
	return Math.round(value * 100) / 100;
}

const CURRENT_VAT_RATES = ['8.1', '3.8', '2.6', '0'];
const SERVICE_UNITS = ['hour', 'day'];

/** The body of POST /catalog-items for a line of a draft; null while the line cannot be one. */
export function catalogItemFromLine(
	line: { name: string; description: string; unit: string; unitPrice: string; vatRate: string },
	options: { withVat: boolean; defaultVatRate: number }
) {
	const name = line.name.replace(/\s*\n\s*/g, ' ').trim();
	const unitPrice = parseChf(line.unitPrice);
	if (name === '' || unitPrice === null || unitPrice < 0) return null;
	return {
		name,
		description: line.description.trim() || null,
		type: SERVICE_UNITS.includes(line.unit) ? ('service' as const) : ('product' as const),
		unit: line.unit,
		unitPrice,
		vatRate:
			options.withVat && CURRENT_VAT_RATES.includes(line.vatRate)
				? Number(line.vatRate)
				: options.defaultVatRate,
		sku: null,
		isActive: true
	};
}
