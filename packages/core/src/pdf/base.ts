import type PDFDocument from 'pdfkit';
import { rappen } from '../shared/money';
import type { Document, DocumentLine } from '../documents/document';
import {
	senderHeaderNames,
	type ClientSnapshot,
	type SenderSnapshot
} from '../documents/snapshots';
import {
	clientAddressLines,
	formatAmount,
	formatMoney,
	formatPercent,
	formatQuantity,
	formatQuantityNumber,
	formatVatRate,
	senderAddressLines,
	UNIT_LABELS_DE
} from './format';
import { drawLogo } from './logo';
import { toParagraphs } from './rich-text';

/**
 * Layout shared by every document PDF. Values and labels follow the old app so the
 * new PDFs look like the ones customers already received.
 */
export type Pdf = InstanceType<typeof PDFDocument>;

// A4 in points
export const PAGE_WIDTH = 595.28;
export const PAGE_HEIGHT = 841.89;
export const MARGIN_LEFT = 50;
export const MARGIN_RIGHT = 50;
export const MARGIN_TOP = 50;
export const MARGIN_BOTTOM = 50;
export const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;

export const TEXT_COLOR = '#1a1a1a';
export const MUTED_COLOR = '#666666';
export const WARNING_COLOR = '#dc2626';
export const LIGHT_GRAY = '#f5f5f5';
export const ROW_STRIPE = '#fafafa';
export const BORDER_COLOR = '#e0e0e0';

export const FONT_SIZE_HEADING = 12;
export const FONT_SIZE_BODY = 10;
export const FONT_SIZE_SMALL = 8;

/** Height reserved for the QR-bill payment part (105 mm). */
export const QR_BILL_HEIGHT = 297.64;

export const FONT = 'Helvetica';
export const FONT_BOLD = 'Helvetica-Bold';
export const FONT_ITALIC = 'Helvetica-Oblique';
export const FONT_BOLD_ITALIC = 'Helvetica-BoldOblique';

export interface PdfContext {
	doc: Pdf;
	sender: SenderSnapshot;
	client: ClientSnapshot;
	/** PNG or JPEG bytes of the logo, if the host loaded it. */
	logo: Uint8Array | null;
}

export const DOCUMENT_TITLES_DE = {
	offer: 'Offerte',
	invoice: 'Rechnung',
	delivery_note: 'Lieferschein',
	credit_note: 'Gutschrift'
} as const;

/** Logo left, sender block right-aligned; returns the y below the header. */
export function renderHeader(ctx: PdfContext, options: { showVatNumber: boolean }): number {
	const { doc, sender, logo } = ctx;
	let bottom = MARGIN_TOP;
	const senderX = PAGE_WIDTH - MARGIN_RIGHT - 180;
	const line = (text: string, y: number, font = FONT) => {
		doc.font(font).text(text, senderX, y, { width: 180, align: 'right' });
		return y + FONT_SIZE_SMALL + 2;
	};

	if (logo && drawLogo(doc, logo, MARGIN_LEFT, MARGIN_TOP, [80, 60]))
		bottom = Math.max(bottom, MARGIN_TOP + 60);

	doc.fillColor(TEXT_COLOR).fontSize(FONT_SIZE_SMALL);
	const names = senderHeaderNames(sender);
	let y = line(names.primary, MARGIN_TOP, FONT_BOLD);
	if (names.secondary) y = line(names.secondary, y);
	for (const addressLine of senderAddressLines(sender)) y = line(addressLine, y);
	if (sender.email) y = line(sender.email, y);
	if (sender.phone) y = line(sender.phone, y);
	if (options.showVatNumber && sender.vatNumber) y = line(`MwSt-Nr: ${sender.vatNumber}`, y);

	return Math.max(bottom, y) + 20;
}

export function renderRecipient(ctx: PdfContext, y: number): number {
	const { doc, client } = ctx;
	doc.fillColor(TEXT_COLOR).font(FONT).fontSize(FONT_SIZE_BODY);
	for (const line of clientAddressLines(client)) {
		doc.text(line, MARGIN_LEFT, y, { width: 200 });
		y += FONT_SIZE_BODY + 3;
	}
	return y + 30;
}

export function renderDocumentTitle(
	ctx: PdfContext,
	y: number,
	title: string,
	color = TEXT_COLOR
): number {
	ctx.doc.fillColor(color).font(FONT_BOLD).fontSize(FONT_SIZE_HEADING).text(title, MARGIN_LEFT, y);
	return y + FONT_SIZE_HEADING + 15;
}

export function renderMetadata(
	ctx: PdfContext,
	y: number,
	items: readonly { label: string; value: string }[],
	labelWidth = 100
): number {
	const { doc } = ctx;
	doc.fillColor(TEXT_COLOR).fontSize(FONT_SIZE_BODY);
	for (const item of items) {
		doc.font(FONT_BOLD).text(`${item.label}:`, MARGIN_LEFT, y);
		doc.font(FONT).text(item.value, MARGIN_LEFT + labelWidth, y);
		y += FONT_SIZE_BODY + 4;
	}
	return y + 15;
}

export function renderHeading(ctx: PdfContext, y: number, text: string | null): number {
	if (!text) return y;
	const { doc } = ctx;
	doc
		.fillColor(TEXT_COLOR)
		.font(FONT_BOLD)
		.fontSize(FONT_SIZE_HEADING)
		.text(text, MARGIN_LEFT, y, { width: CONTENT_WIDTH });
	return doc.y + 15;
}

/** Free text (plain or Tiptap) as paragraphs. */
export function renderRichText(
	ctx: PdfContext,
	y: number,
	content: string,
	options: { fontSize: number; lineGap: number }
): number {
	const { doc } = ctx;
	const indent = 15;
	const fontOf = (run: { bold: boolean; italic: boolean }) =>
		run.bold && run.italic
			? FONT_BOLD_ITALIC
			: run.bold
				? FONT_BOLD
				: run.italic
					? FONT_ITALIC
					: FONT;
	for (const paragraph of toParagraphs(content)) {
		const x = MARGIN_LEFT + indent * paragraph.level;
		const width = CONTENT_WIDTH - indent * paragraph.level;
		if (paragraph.text === '' && paragraph.prefix === '') {
			y += options.fontSize + options.lineGap;
			continue;
		}
		const runs = paragraph.prefix
			? [
					{ text: paragraph.prefix, bold: paragraph.bold, italic: paragraph.italic },
					...paragraph.runs
				]
			: paragraph.runs;
		doc.fillColor(TEXT_COLOR).fontSize(options.fontSize);
		// PDFKit keeps wrapping across calls while `continued` is set, and carries width and gap over.
		doc.font(fontOf(runs[0]!)).text(runs[0]!.text, x, y, {
			width,
			lineGap: options.lineGap,
			continued: runs.length > 1
		});
		runs.slice(1).forEach((run, i) => {
			doc.font(fontOf(run)).text(run.text, { continued: i < runs.length - 2 });
		});
		y = doc.y + options.lineGap;
	}
	return y;
}

export function renderIntro(ctx: PdfContext, y: number, intro: string | null): number {
	if (!intro) return y;
	return renderRichText(ctx, y, intro, { fontSize: FONT_SIZE_BODY, lineGap: 4 }) + 16;
}

export function renderNotes(ctx: PdfContext, y: number, notes: string | null): number {
	if (!notes) return y;
	const { doc } = ctx;
	y = ensureSpace(doc, y, 60);
	doc
		.fillColor(TEXT_COLOR)
		.font(FONT_BOLD)
		.fontSize(FONT_SIZE_BODY)
		.text('Bemerkungen', MARGIN_LEFT, y);
	y += FONT_SIZE_BODY + 6;
	return renderRichText(ctx, y, notes, { fontSize: FONT_SIZE_BODY, lineGap: 3 }) + 17;
}

/** Terms always start on a new page, like the old PDFs. */
export function renderTerms(ctx: PdfContext, terms: string | null): void {
	if (!terms) return;
	const { doc } = ctx;
	doc.addPage();
	let y = MARGIN_TOP;
	doc
		.fillColor(TEXT_COLOR)
		.font(FONT_BOLD)
		.fontSize(FONT_SIZE_BODY)
		.text('Allgemeine Geschäftsbedingungen', MARGIN_LEFT, y);
	y += FONT_SIZE_BODY + 6;
	renderRichText(ctx, y, terms, { fontSize: FONT_SIZE_SMALL, lineGap: 3 });
}

// ------------------------------------------------------------------ line table

interface Column {
	header: string;
	width: number;
	align: 'left' | 'right';
}

const COLUMNS_WITH_VAT: Column[] = [
	{ header: 'Pos', width: 30, align: 'left' },
	{ header: 'Beschreibung', width: 200, align: 'left' },
	{ header: 'Menge', width: 60, align: 'right' },
	{ header: 'Einzelpreis', width: 80, align: 'right' },
	{ header: 'MwSt', width: 45, align: 'right' },
	{ header: 'Betrag', width: 80, align: 'right' }
];

const COLUMNS_WITHOUT_VAT: Column[] = [
	{ header: 'Pos', width: 30, align: 'left' },
	{ header: 'Beschreibung', width: 245, align: 'left' },
	{ header: 'Menge', width: 60, align: 'right' },
	{ header: 'Einzelpreis', width: 80, align: 'right' },
	{ header: 'Betrag', width: 80, align: 'right' }
];

const COLUMNS_NO_PRICING: Column[] = [
	{ header: 'Pos', width: 40, align: 'left' },
	{ header: 'Beschreibung', width: 300, align: 'left' },
	{ header: 'Menge', width: 80, align: 'right' },
	{ header: 'Einheit', width: 75, align: 'left' }
];

function renderTableHeader(doc: Pdf, y: number, columns: Column[]): number {
	doc.fillColor(LIGHT_GRAY).rect(MARGIN_LEFT, y, CONTENT_WIDTH, 20).fill();
	doc.fillColor(TEXT_COLOR).font(FONT_BOLD).fontSize(FONT_SIZE_SMALL);
	let x = MARGIN_LEFT + 5;
	for (const col of columns) {
		doc.text(col.header, x, y + 6, { width: col.width - 10, align: col.align });
		x += col.width;
	}
	return y + 22;
}

function descriptionOf(line: DocumentLine, separator: string): string {
	return line.description ? `${line.name}${separator}${line.description}` : line.name;
}

function renderRow(
	doc: Pdf,
	y: number,
	rowHeight: number,
	position: number,
	cells: readonly string[],
	columns: Column[],
	textOffset: number
): void {
	if (position % 2 === 0)
		doc.fillColor(ROW_STRIPE).rect(MARGIN_LEFT, y, CONTENT_WIDTH, rowHeight).fill();
	doc
		.strokeColor(BORDER_COLOR)
		.lineWidth(0.5)
		.moveTo(MARGIN_LEFT, y + rowHeight)
		.lineTo(MARGIN_LEFT + CONTENT_WIDTH, y + rowHeight)
		.stroke();
	doc.fillColor(TEXT_COLOR);
	let x = MARGIN_LEFT + 5;
	cells.forEach((cell, i) => {
		const col = columns[i];
		if (!col) return;
		doc.text(cell, x, y + textOffset, { width: col.width - 10, align: col.align });
		x += col.width;
	});
}

/** Priced lines (offer, invoice, credit note). */
export function renderLinesTable(
	ctx: PdfContext,
	y: number,
	lines: readonly DocumentLine[],
	vatEnabled: boolean
): number {
	const { doc } = ctx;
	const columns = vatEnabled ? COLUMNS_WITH_VAT : COLUMNS_WITHOUT_VAT;
	const descriptionWidth = (columns[1]?.width ?? 200) - 10;
	y = renderTableHeader(doc, y, columns);
	doc.font(FONT).fontSize(FONT_SIZE_SMALL);

	for (const line of [...lines].sort((a, b) => a.position - b.position)) {
		const description = descriptionOf(line, '\n');
		const rowHeight = Math.max(
			25,
			doc.heightOfString(description, { width: descriptionWidth }) + 10
		);
		if (y + rowHeight > PAGE_HEIGHT - MARGIN_BOTTOM - 150) {
			doc.addPage();
			y = renderTableHeader(doc, MARGIN_TOP, columns);
			doc.font(FONT).fontSize(FONT_SIZE_SMALL);
		}
		const cells: string[] = [
			String(line.position),
			description,
			formatQuantity(line.quantity, line.unit),
			formatAmount(line.unitPrice ?? rappen(0))
		];
		if (vatEnabled) cells.push(formatVatRate(line.vatRate));
		cells.push(formatAmount(line.lineTotal));
		renderRow(doc, y, rowHeight, line.position, cells, columns, 4);
		y += rowHeight;
	}
	return y + 15;
}

/** Delivery note lines: no prices, unit in its own column. */
export function renderUnpricedLinesTable(
	ctx: PdfContext,
	y: number,
	lines: readonly DocumentLine[]
): number {
	const { doc } = ctx;
	const columns = COLUMNS_NO_PRICING;
	y = renderTableHeader(doc, y, columns);
	doc.font(FONT).fontSize(FONT_SIZE_SMALL);

	for (const line of [...lines].sort((a, b) => a.position - b.position)) {
		const description = descriptionOf(line, ' - ');
		const rowHeight = Math.max(
			25,
			doc.heightOfString(description, { width: (columns[1]?.width ?? 300) - 10 }) + 12
		);
		if (y + rowHeight > PAGE_HEIGHT - MARGIN_BOTTOM - 100) {
			doc.addPage();
			y = renderTableHeader(doc, MARGIN_TOP, columns);
			doc.font(FONT).fontSize(FONT_SIZE_SMALL);
		}
		const cells = [
			String(line.position),
			description,
			formatQuantityNumber(line.quantity),
			UNIT_LABELS_DE[line.unit]
		];
		renderRow(doc, y, rowHeight, line.position, cells, columns, 6);
		y += rowHeight;
	}
	return y + 15;
}

// ------------------------------------------------------------------ totals

type Totals = Pick<
	Document,
	| 'subtotal'
	| 'discountPct'
	| 'discountName'
	| 'discountAmount'
	| 'vatBreakdown'
	| 'vatTotal'
	| 'roundingAmount'
	| 'total'
	| 'vatEnabled'
>;

export function renderTotals(ctx: PdfContext, y: number, totals: Totals): number {
	const { doc } = ctx;
	const totalsX = PAGE_WIDTH - MARGIN_RIGHT - 200;
	const labelWidth = 120;
	const valueWidth = 80;
	const row = (label: string, value: string) => {
		doc.text(label, totalsX, y);
		doc.text(value, totalsX + labelWidth, y, { width: valueWidth, align: 'right' });
		y += FONT_SIZE_BODY + 4;
	};

	doc.fillColor(TEXT_COLOR).font(FONT).fontSize(FONT_SIZE_BODY);
	row('Zwischensumme:', formatMoney(totals.subtotal));

	if (totals.discountPct !== null && totals.discountPct > 0) {
		const label = totals.discountName
			? `Rabatt (${totals.discountName}, ${formatPercent(totals.discountPct)}):`
			: `Rabatt (${formatPercent(totals.discountPct)}):`;
		row(label, `-${formatMoney(totals.discountAmount)}`);
	}

	if (totals.vatEnabled) {
		if (totals.vatBreakdown.length > 0) {
			for (const entry of totals.vatBreakdown) {
				if (entry.amount !== 0) row(`MwSt ${entry.rate}%:`, formatMoney(entry.amount));
			}
		} else {
			row('MwSt:', formatMoney(totals.vatTotal));
		}
	}

	if (totals.roundingAmount !== 0) row('Rundung:', formatMoney(totals.roundingAmount));

	doc
		.strokeColor(BORDER_COLOR)
		.lineWidth(1)
		.moveTo(totalsX, y)
		.lineTo(totalsX + labelWidth + valueWidth, y)
		.stroke();
	y += 8;

	doc.font(FONT_BOLD).fontSize(FONT_SIZE_HEADING);
	doc.text(totals.vatEnabled ? 'Total (inkl. MwSt):' : 'Total:', totalsX, y);
	doc.text(formatMoney(totals.total), totalsX + labelWidth, y, {
		width: valueWidth,
		align: 'right'
	});
	return y + 30;
}

/** Key/value money table used by reminders and receipts (wide labels, left aligned). */
export function renderAmountTable(
	ctx: PdfContext,
	y: number,
	title: string,
	rows: readonly { label: string; value: string; emphasis?: boolean }[]
): number {
	const { doc } = ctx;
	const labelWidth = 280;
	const valueWidth = 150;
	doc.fillColor(TEXT_COLOR).font(FONT_BOLD).fontSize(FONT_SIZE_BODY).text(title, MARGIN_LEFT, y);
	y += FONT_SIZE_BODY + 10;
	for (const r of rows) {
		if (r.emphasis) {
			y += 4;
			doc
				.strokeColor(BORDER_COLOR)
				.lineWidth(1)
				.moveTo(MARGIN_LEFT, y)
				.lineTo(MARGIN_LEFT + labelWidth + valueWidth, y)
				.stroke();
			y += 8;
			doc.font(FONT_BOLD).fontSize(FONT_SIZE_HEADING);
		} else {
			doc.font(FONT).fontSize(FONT_SIZE_BODY);
		}
		doc.fillColor(TEXT_COLOR).text(r.label, MARGIN_LEFT, y);
		doc.text(r.value, MARGIN_LEFT + labelWidth, y, { width: valueWidth, align: 'right' });
		y += (r.emphasis ? FONT_SIZE_HEADING : FONT_SIZE_BODY) + 4;
	}
	return y + 20;
}

export function renderSignatureSection(ctx: PdfContext, y: number): number {
	const { doc } = ctx;
	doc
		.fillColor(TEXT_COLOR)
		.font(FONT_BOLD)
		.fontSize(FONT_SIZE_BODY)
		.text('Empfangsbestätigung', MARGIN_LEFT, y);
	y += FONT_SIZE_BODY + 15;
	doc.font(FONT).fontSize(FONT_SIZE_SMALL);
	doc.text('Datum:', MARGIN_LEFT, y);
	doc
		.strokeColor(BORDER_COLOR)
		.lineWidth(0.5)
		.moveTo(MARGIN_LEFT + 40, y + 10)
		.lineTo(MARGIN_LEFT + 180, y + 10)
		.stroke();
	doc.text('Unterschrift:', MARGIN_LEFT + 220, y);
	doc
		.moveTo(MARGIN_LEFT + 280, y + 10)
		.lineTo(MARGIN_LEFT + 420, y + 10)
		.stroke();
	return y + 40;
}

/**
 * "Seite 1 von 2" on every buffered page except the ones listed in `skip` (the
 * QR-bill page must carry no other print, SIX IG). Call once, right before `end()`.
 */
export function renderPageNumbers(doc: Pdf, options: { skip?: readonly number[] } = {}): void {
	const range = doc.bufferedPageRange();
	for (let i = range.start; i < range.start + range.count; i++) {
		if (options.skip?.includes(i)) continue;
		doc.switchToPage(i);
		// Writing below the bottom margin would make PDFKit add a page; lift the margin for the footer.
		const bottom = doc.page.margins.bottom;
		doc.page.margins.bottom = 0;
		doc
			.fillColor(MUTED_COLOR)
			.font(FONT)
			.fontSize(FONT_SIZE_SMALL)
			.text(`Seite ${i - range.start + 1} von ${range.count}`, MARGIN_LEFT, PAGE_HEIGHT - 30, {
				width: CONTENT_WIDTH,
				align: 'center',
				lineBreak: false
			});
		doc.page.margins.bottom = bottom;
	}
}

/** Large diagonal mark on every buffered page, for documents that are not real. Call before `end()`. */
export function renderWatermark(doc: Pdf, text: string): void {
	const range = doc.bufferedPageRange();
	const y = PAGE_HEIGHT / 2 - 40;
	for (let i = range.start; i < range.start + range.count; i++) {
		doc.switchToPage(i);
		doc
			.save()
			.rotate(-35, { origin: [PAGE_WIDTH / 2, PAGE_HEIGHT / 2] })
			.font(FONT_BOLD)
			.fontSize(84)
			.fillColor('#c0c0c0')
			.fillOpacity(0.28)
			.text(text, 0, y, { width: PAGE_WIDTH, align: 'center', lineBreak: false })
			.restore();
	}
}

/** Starts a new page when fewer than `needed` points remain. */
export function ensureSpace(doc: Pdf, y: number, needed: number): number {
	if (PAGE_HEIGHT - y - MARGIN_BOTTOM < needed) {
		doc.addPage();
		return MARGIN_TOP;
	}
	return y;
}

/** Index of the current page inside the buffered range. */
export function currentPageIndex(doc: Pdf): number {
	const range = doc.bufferedPageRange();
	return range.start + range.count - 1;
}

/** Labelled address block (delivery address on delivery notes). */
export function renderAddressBlock(
	ctx: PdfContext,
	y: number,
	title: string,
	lines: readonly string[]
): number {
	const { doc } = ctx;
	doc.fillColor(TEXT_COLOR).font(FONT_BOLD).fontSize(FONT_SIZE_BODY).text(title, MARGIN_LEFT, y);
	y += FONT_SIZE_BODY + 6;
	doc.font(FONT);
	for (const line of lines) {
		doc.text(line, MARGIN_LEFT, y);
		y += FONT_SIZE_BODY + 3;
	}
	return y + 15;
}
