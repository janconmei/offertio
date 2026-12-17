import PDFDocument from 'pdfkit';
import { domainError, err, ok, type Result } from '../../shared/result';
import type { Document, DocumentLine } from '../../documents/document';
import type { ClientSnapshot, SenderSnapshot } from '../../documents/snapshots';
import {
	DOCUMENT_TITLES_DE,
	FONT_ITALIC,
	MARGIN_BOTTOM,
	MARGIN_LEFT,
	MARGIN_RIGHT,
	MARGIN_TOP,
	MUTED_COLOR,
	PAGE_HEIGHT,
	PAGE_WIDTH,
	QR_BILL_HEIGHT,
	currentPageIndex,
	renderAddressBlock,
	renderDocumentTitle,
	renderHeader,
	renderHeading,
	renderIntro,
	renderLinesTable,
	renderMetadata,
	renderNotes,
	renderPageNumbers,
	renderRecipient,
	renderSignatureSection,
	renderTerms,
	renderTotals,
	renderUnpricedLinesTable,
	renderWatermark,
	type PdfContext
} from '../base';
import { formatAddressLines, formatPdfDate } from '../format';
import { attachQrBill, buildQrBillData } from '../qr-bill';

export interface DocumentPdfInput {
	document: Document;
	lines: readonly DocumentLine[];
	/** Pipeline title, printed as heading above the lines. */
	title: string;
	/** Sender and client: the document's snapshots, or freshly built ones for a draft preview. */
	sender: SenderSnapshot;
	client: ClientSnapshot;
	logo: Uint8Array | null;
	/** Numbers of related documents, shown on delivery notes and credit notes. */
	related?: { offerNumber?: string | null; invoiceNumber?: string | null } | undefined;
	/** Drafts render as preview: "Entwurf" instead of a number, placeholder instead of the QR-bill. */
	preview?: boolean | undefined;
	/** Printed large across every page. */
	watermark?: string | undefined;
	/** Sample documents: a preview that still draws the real QR-bill. */
	samplePaymentPart?: boolean | undefined;
	/** Sample documents: shown in place of the QR-bill while it cannot be drawn yet. */
	paymentPartGap?: string | undefined;
}

/**
 * Renders a finalized document (or a draft preview) to PDF bytes. Reads nothing but
 * the input: the document is the single source (Invariante 11).
 */
export async function renderDocumentPdf(input: DocumentPdfInput): Promise<Result<Uint8Array>> {
	const { document, lines, sender, client } = input;
	const isPreview = input.preview === true;
	if (!isPreview && document.finalizedAt === null) {
		return err(
			domainError(
				'precondition_failed',
				'Only finalized documents are rendered; use a preview for drafts'
			)
		);
	}

	const doc = new PDFDocument({
		size: 'A4',
		margins: { top: MARGIN_TOP, bottom: MARGIN_BOTTOM, left: MARGIN_LEFT, right: MARGIN_RIGHT },
		bufferPages: true,
		info: {
			Title: `${DOCUMENT_TITLES_DE[document.type]} ${document.number ?? ''}`.trim(),
			Producer: 'Offertio'
		}
	});
	const ctx: PdfContext = { doc, sender, client, logo: input.logo };
	const number = document.number ?? (isPreview ? 'Entwurf' : document.id.slice(0, 8));

	let y = renderHeader(ctx, { showVatNumber: document.vatEnabled });
	y = renderRecipient(ctx, y);
	y = renderDocumentTitle(ctx, y, `${DOCUMENT_TITLES_DE[document.type]} ${number}`);

	const meta: { label: string; value: string }[] = [];
	switch (document.type) {
		case 'offer':
			meta.push({ label: 'Datum', value: formatPdfDate(document.issueDate) });
			meta.push({ label: 'Gültig bis', value: formatPdfDate(document.validUntil) });
			break;
		case 'invoice':
			meta.push({ label: 'Rechnungsdatum', value: formatPdfDate(document.issueDate) });
			meta.push({ label: 'Fälligkeitsdatum', value: formatPdfDate(document.dueDate) });
			if (document.paymentTermsDays > 0)
				meta.push({ label: 'Zahlungsfrist', value: `${document.paymentTermsDays} Tage` });
			break;
		case 'delivery_note':
			meta.push({ label: 'Lieferdatum', value: formatPdfDate(document.deliveryDate) });
			if (input.related?.offerNumber)
				meta.push({ label: 'Offerte', value: input.related.offerNumber });
			if (input.related?.invoiceNumber)
				meta.push({ label: 'Rechnung', value: input.related.invoiceNumber });
			break;
		case 'credit_note':
			meta.push({ label: 'Datum', value: formatPdfDate(document.issueDate) });
			if (input.related?.invoiceNumber)
				meta.push({ label: 'Zu Rechnung', value: input.related.invoiceNumber });
			break;
	}
	y = renderMetadata(ctx, y, meta);
	y = renderHeading(ctx, y, input.title);

	const skipFooterOn: number[] = [];

	if (document.type === 'delivery_note') {
		if (document.deliveryAddress) {
			const address = document.deliveryAddress;
			y = renderAddressBlock(
				ctx,
				y,
				'Lieferadresse',
				formatAddressLines(address, address.name || client.name)
			);
		}
		y = renderUnpricedLinesTable(ctx, y, lines);
		y = renderNotes(ctx, y, document.notes);
		renderSignatureSection(ctx, y);
	} else {
		y = renderIntro(ctx, y, document.intro);
		y = renderLinesTable(ctx, y, lines, document.vatEnabled);
		y = renderTotals(ctx, y, document);
		y = renderNotes(ctx, y, document.notes);

		if (document.type === 'invoice') {
			if (isPreview && input.paymentPartGap) {
				if (PAGE_HEIGHT - y - MARGIN_BOTTOM < QR_BILL_HEIGHT + 20) doc.addPage();
				renderPaymentPartGap(ctx, input.paymentPartGap);
				renderTerms(ctx, document.terms);
			} else if (isPreview && !input.samplePaymentPart) {
				doc
					.fillColor(MUTED_COLOR)
					.font(FONT_ITALIC)
					.fontSize(10)
					.text(
						'[QR-Einzahlungsschein wird beim Finalisieren hinzugefügt]',
						MARGIN_LEFT,
						PAGE_HEIGHT - MARGIN_BOTTOM - 50,
						{
							width: PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT,
							align: 'center'
						}
					);
				renderTerms(ctx, document.terms);
			} else {
				const qr = buildQrBillData(document, sender, client, document.total);
				if (!qr.ok) return qr;
				if (PAGE_HEIGHT - y - MARGIN_BOTTOM < QR_BILL_HEIGHT + 20) doc.addPage();
				const attached = attachQrBill(doc, qr.value);
				if (!attached.ok) return attached;
				skipFooterOn.push(currentPageIndex(doc));
				// Terms follow on their own page so the payment part stays the last thing before them
				// is read; the old app dropped them on invoices (docs/decisions.md, 9).
				renderTerms(ctx, document.terms);
			}
		} else {
			renderTerms(ctx, document.terms);
		}
	}

	renderPageNumbers(doc, { skip: skipFooterOn });
	if (input.watermark) renderWatermark(doc, input.watermark);
	return ok(await finish(doc));
}

/** A dashed frame where the QR-bill will go, so a sample shows the gap instead of hiding it. */
function renderPaymentPartGap(ctx: PdfContext, text: string): void {
	const { doc } = ctx;
	const top = PAGE_HEIGHT - QR_BILL_HEIGHT;
	doc
		.save()
		.dash(4, { space: 3 })
		.strokeColor(MUTED_COLOR)
		.lineWidth(0.7)
		.rect(MARGIN_LEFT, top + 10, PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT, QR_BILL_HEIGHT - 30)
		.stroke()
		.restore();
	doc
		.fillColor(MUTED_COLOR)
		.font(FONT_ITALIC)
		.fontSize(11)
		.text(text, MARGIN_LEFT + 30, top + QR_BILL_HEIGHT / 2 - 18, {
			width: PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT - 60,
			align: 'center'
		});
}

/** Collects the PDFKit stream into bytes. */
export function finish(doc: InstanceType<typeof PDFDocument>): Promise<Uint8Array> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		doc.on('data', (chunk: Buffer) => chunks.push(chunk));
		doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
		doc.on('error', reject);
		doc.end();
	});
}
