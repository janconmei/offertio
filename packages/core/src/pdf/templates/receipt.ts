import PDFDocument from 'pdfkit';
import { domainError, err, ok, type Result } from '../../shared/result';
import type { IsoDate } from '../../shared/dates';
import { rappen, type Rappen } from '../../shared/money';
import type { Invoice } from '../../documents/document';
import type { Payment } from '../../documents/payment';
import type { ClientSnapshot, SenderSnapshot } from '../../documents/snapshots';
import {
	CONTENT_WIDTH,
	FONT,
	FONT_SIZE_BODY,
	MARGIN_BOTTOM,
	MARGIN_LEFT,
	MARGIN_RIGHT,
	MARGIN_TOP,
	TEXT_COLOR,
	renderAmountTable,
	renderDocumentTitle,
	renderHeader,
	renderMetadata,
	renderPageNumbers,
	renderRecipient,
	type PdfContext
} from '../base';
import { formatMoney, formatPdfDate } from '../format';
import { finish } from './documents';

export interface ReceiptPdfInput {
	invoice: Invoice;
	/** The payment this receipt confirms. */
	payment: Payment;
	/** Sum of all live payments including this one. */
	paidTotal: Rappen;
	/** Sum of reminder fees charged on the invoice. */
	reminderFees: Rappen;
	/** Printed receipt number, e.g. derived from the invoice number and payment date. */
	receiptNumber: string;
	/** Date the receipt is issued (today when generated on demand). */
	issuedOn: IsoDate;
	sender: SenderSnapshot;
	client: ClientSnapshot;
	logo: Uint8Array | null;
}

/** Single-page payment confirmation, no QR-bill, no lines. */
export async function renderReceiptPdf(input: ReceiptPdfInput): Promise<Result<Uint8Array>> {
	const { invoice, payment, sender, client } = input;
	if (invoice.finalizedAt === null)
		return err(domainError('precondition_failed', 'Invoice is not finalized'));

	const doc = new PDFDocument({
		size: 'A4',
		margins: { top: MARGIN_TOP, bottom: MARGIN_BOTTOM, left: MARGIN_LEFT, right: MARGIN_RIGHT },
		bufferPages: true,
		info: { Title: `Quittung ${input.receiptNumber}`, Producer: 'Offertio' }
	});
	const ctx: PdfContext = { doc, sender, client, logo: input.logo };

	let y = renderHeader(ctx, { showVatNumber: invoice.vatEnabled });
	y = renderRecipient(ctx, y);
	y = renderDocumentTitle(ctx, y, `Quittung ${input.receiptNumber}`);
	y = renderMetadata(ctx, y, [
		{ label: 'Datum', value: formatPdfDate(input.issuedOn) },
		{ label: 'Bezug', value: `Rechnung ${invoice.number ?? ''}`.trim() },
		{ label: 'Zahlungseingang', value: formatPdfDate(payment.paidOn) }
	]);
	y += 10;
	doc
		.fillColor(TEXT_COLOR)
		.font(FONT)
		.fontSize(FONT_SIZE_BODY)
		.text(
			'Wir bestätigen hiermit den Erhalt der Zahlung für die oben genannte Rechnung.',
			MARGIN_LEFT,
			y,
			{
				width: CONTENT_WIDTH,
				lineGap: 4
			}
		);
	y = doc.y + 25;

	const open = rappen(Math.max(0, invoice.total + input.reminderFees - input.paidTotal));
	const rows: { label: string; value: string; emphasis?: boolean }[] = [
		{ label: 'Rechnungsbetrag:', value: formatMoney(invoice.total) }
	];
	if (input.reminderFees > 0)
		rows.push({ label: 'Mahngebühren:', value: formatMoney(input.reminderFees) });
	rows.push({ label: 'Bezahlter Betrag:', value: formatMoney(payment.amount), emphasis: true });
	rows.push({ label: 'Offener Betrag:', value: formatMoney(open) });
	y = renderAmountTable(ctx, y, 'Zahlungsübersicht', rows);

	doc
		.fillColor(TEXT_COLOR)
		.font(FONT)
		.fontSize(FONT_SIZE_BODY)
		.text('Vielen Dank für die Begleichung der Rechnung.', MARGIN_LEFT, y, {
			width: CONTENT_WIDTH
		});

	renderPageNumbers(doc);
	return ok(await finish(doc));
}
