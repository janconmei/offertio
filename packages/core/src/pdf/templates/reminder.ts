import PDFDocument from 'pdfkit';
import { domainError, err, ok, type Result } from '../../shared/result';
import { rappen, type Rappen } from '../../shared/money';
import type { Invoice } from '../../documents/document';
import { reminderAmountDue, type Reminder } from '../../documents/reminder';
import type { ClientSnapshot, SenderSnapshot } from '../../documents/snapshots';
import {
	FONT,
	FONT_SIZE_BODY,
	MARGIN_BOTTOM,
	MARGIN_LEFT,
	MARGIN_RIGHT,
	MARGIN_TOP,
	PAGE_HEIGHT,
	QR_BILL_HEIGHT,
	TEXT_COLOR,
	WARNING_COLOR,
	currentPageIndex,
	renderAmountTable,
	renderDocumentTitle,
	renderHeader,
	renderMetadata,
	renderPageNumbers,
	renderRecipient,
	renderRichText,
	type PdfContext
} from '../base';
import { formatMoney, formatPdfDate } from '../format';
import { attachQrBill, buildQrBillData } from '../qr-bill';
import { finish } from './documents';

export const REMINDER_TITLES_DE = {
	1: 'Zahlungserinnerung',
	2: '1. Mahnung',
	3: '2. Mahnung'
} as const;

export interface ReminderPdfInput {
	invoice: Invoice;
	reminder: Reminder;
	/** Sum of live payments on the invoice at render time. */
	paid: Rappen;
	sender: SenderSnapshot;
	client: ClientSnapshot;
	logo: Uint8Array | null;
}

/** Reminder with the outstanding amount plus fee on its own QR-bill. */
export async function renderReminderPdf(input: ReminderPdfInput): Promise<Result<Uint8Array>> {
	const { invoice, reminder, sender, client, paid } = input;
	if (invoice.finalizedAt === null)
		return err(domainError('precondition_failed', 'Invoice is not finalized'));

	const title = REMINDER_TITLES_DE[reminder.level];
	const doc = new PDFDocument({
		size: 'A4',
		margins: { top: MARGIN_TOP, bottom: MARGIN_BOTTOM, left: MARGIN_LEFT, right: MARGIN_RIGHT },
		bufferPages: true,
		info: { Title: `${title} ${invoice.number ?? ''}`.trim(), Producer: 'Offertio' }
	});
	const ctx: PdfContext = { doc, sender, client, logo: input.logo };

	let y = renderHeader(ctx, { showVatNumber: invoice.vatEnabled });
	y = renderRecipient(ctx, y);
	y = renderDocumentTitle(ctx, y, title, reminder.level === 1 ? TEXT_COLOR : WARNING_COLOR) - 7;
	doc
		.fillColor(TEXT_COLOR)
		.font(FONT)
		.fontSize(FONT_SIZE_BODY)
		.text(`zu Rechnung ${invoice.number ?? ''}`, MARGIN_LEFT, y);
	y += FONT_SIZE_BODY + 20;

	y = renderMetadata(
		ctx,
		y,
		[
			{ label: 'Datum', value: formatPdfDate(reminder.issuedOn) },
			{ label: 'Ursprüngliches Fälligkeitsdatum', value: formatPdfDate(invoice.dueDate) },
			{ label: 'Neue Zahlungsfrist', value: formatPdfDate(reminder.dueOn) }
		],
		180
	);
	y += 5;

	if (reminder.text) {
		y = renderRichText(ctx, y, reminder.text, { fontSize: FONT_SIZE_BODY, lineGap: 4 }) + 21;
	}

	const outstanding = rappen(invoice.total - paid);
	const due = reminderAmountDue(invoice.total, paid, reminder.fee);
	const rows: { label: string; value: string; emphasis?: boolean }[] = [
		{ label: 'Rechnungsbetrag:', value: formatMoney(invoice.total) }
	];
	if (paid > 0) rows.push({ label: 'Bereits bezahlt:', value: `-${formatMoney(paid)}` });
	rows.push({ label: 'Ausstehender Betrag:', value: formatMoney(outstanding) });
	if (reminder.fee !== null && reminder.fee > 0)
		rows.push({ label: 'Mahngebühr:', value: formatMoney(reminder.fee) });
	rows.push({ label: 'Zu zahlender Betrag:', value: formatMoney(due), emphasis: true });
	y = renderAmountTable(ctx, y, 'Betragsübersicht', rows) + 20;

	const qr = buildQrBillData(
		invoice,
		sender,
		client,
		due,
		`${title} zu ${invoice.number ?? ''}`.trim()
	);
	if (!qr.ok) return qr;
	if (PAGE_HEIGHT - y - MARGIN_BOTTOM < QR_BILL_HEIGHT + 20) doc.addPage();
	const attached = attachQrBill(doc, qr.value);
	if (!attached.ok) return attached;

	renderPageNumbers(doc, { skip: [currentPageIndex(doc)] });
	return ok(await finish(doc));
}
