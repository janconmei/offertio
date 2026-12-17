import type { IsoDateTime } from '../../shared/dates';
import type { Uuid } from '../../shared/ids';
import { rappen } from '../../shared/money';
import { isCurrentVatRate, type CurrentVatRate, type VatRate } from '../../swiss/vat';
import type { DocumentType } from '../../entities/base';
import type { Organisation } from '../../entities/organisation';
import {
	calculateTotals,
	type CalculationLine,
	type DocumentTotals
} from '../../documents/calculation';
import { hasPrices, type DocumentLine } from '../../documents/document';
import type { IdGenerator } from '../../ports';
import type { LineInput } from './inputs';

export interface BuiltLines {
	lines: DocumentLine[];
	totals: DocumentTotals;
}

/**
 * Turns client input into persisted lines with computed totals. Delivery notes
 * carry no prices; documents without VAT force every rate to 0.
 */
export function buildLines(
	input: readonly LineInput[],
	options: {
		ids: IdGenerator;
		now: IsoDateTime;
		organisationId: Uuid;
		documentId: Uuid;
		type: DocumentType;
		organisation: Pick<Organisation, 'defaultVatRate' | 'roundTotalTo5'>;
		vatEnabled: boolean;
		discountPct: number | null;
		/** Current lines of the document; ids named in the input are reused from here. */
		existing?: readonly DocumentLine[];
	}
): BuiltLines {
	const priced = hasPrices(options.type);
	const existing = new Map((options.existing ?? []).map((line) => [line.id, line]));
	const usedIds = new Set<Uuid>();
	const idFor = (line: LineInput): Uuid => {
		const keep = line.id !== undefined && existing.has(line.id) && !usedIds.has(line.id);
		const id = keep ? (line.id as Uuid) : options.ids.next();
		usedIds.add(id);
		return id;
	};
	const calcLines: CalculationLine[] = input.map((line) => ({
		quantity: line.quantity,
		unitPrice: priced ? (line.unitPrice ?? rappen(0)) : null,
		discountPct: priced ? (line.discountPct ?? null) : null,
		vatRate: effectiveVatRate(
			line.vatRate ?? undefined,
			options.vatEnabled,
			options.organisation.defaultVatRate
		)
	}));

	const totals = calculateTotals(calcLines, {
		discountPct: priced ? options.discountPct : null,
		vatEnabled: options.vatEnabled && priced,
		roundTotalTo5: options.organisation.roundTotalTo5
	});

	const lines: DocumentLine[] = input.map((line, i) => {
		const calc = calcLines[i]!;
		const id = idFor(line);
		return {
			id,
			organisationId: options.organisationId,
			createdAt: existing.get(id)?.createdAt ?? options.now,
			updatedAt: options.now,
			documentId: options.documentId,
			position: i + 1,
			name: line.name,
			description: line.description ?? null,
			quantity: line.quantity,
			unit: line.unit,
			unitPrice: calc.unitPrice,
			discountPct: calc.discountPct,
			vatRate: calc.vatRate,
			lineTotal: totals.lineTotals[i] ?? rappen(0),
			catalogItemId: line.catalogItemId ?? null,
			projectId: line.projectId ?? null
		};
	});

	return { lines, totals };
}

function effectiveVatRate(
	requested: VatRate | undefined,
	vatEnabled: boolean,
	defaultRate: CurrentVatRate
): VatRate {
	if (!vatEnabled) return 0;
	return requested ?? defaultRate;
}

/** Copies existing lines onto a new document (invoice from offer, credit note from invoice). */
export function linesToInput(
	lines: readonly DocumentLine[],
	options?: { withoutPrices?: boolean }
): LineInput[] {
	return [...lines]
		.sort((a, b) => a.position - b.position)
		.map((line) => {
			const input: LineInput = {
				id: line.id,
				name: line.name,
				quantity: line.quantity,
				unit: line.unit
			};
			// Legacy rates cannot be chosen for new documents; the organisation default applies instead.
			if (isCurrentVatRate(line.vatRate)) input.vatRate = line.vatRate;
			if (line.description !== null) input.description = line.description;
			if (!options?.withoutPrices && line.unitPrice !== null) input.unitPrice = line.unitPrice;
			if (!options?.withoutPrices && line.discountPct !== null)
				input.discountPct = line.discountPct;
			if (line.catalogItemId !== null) input.catalogItemId = line.catalogItemId;
			if (line.projectId !== null) input.projectId = line.projectId;
			return input;
		});
}
