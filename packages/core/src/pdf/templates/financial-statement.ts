import PDFDocument from 'pdfkit';
import { SWISS_TIME_ZONE } from '../../shared/dates';
import { rappen } from '../../shared/money';
import { ok, type Result } from '../../shared/result';
import type { Organisation } from '../../entities/organisation';
import type { ExpenseCategory } from '../../expenses/expense';
import type { FinancialStatement, StatementVat } from '../../reports/financial-statement';
import {
	BORDER_COLOR,
	CONTENT_WIDTH,
	FONT,
	FONT_BOLD,
	LIGHT_GRAY,
	MARGIN_BOTTOM,
	MARGIN_LEFT,
	MARGIN_RIGHT,
	MARGIN_TOP,
	MUTED_COLOR,
	PAGE_HEIGHT,
	ROW_STRIPE,
	TEXT_COLOR,
	renderPageNumbers,
	type Pdf
} from '../base';
import { drawLogo } from '../logo';
import { formatMoney, formatQuantityNumber, formatVatRate } from '../format';
import { finish } from './documents';

export interface FinancialStatementPdfInput {
	statement: FinancialStatement;
	organisation: Pick<Organisation, 'name' | 'street' | 'postalCode' | 'city'>;
	logo: Uint8Array | null;
	generatedAt: Date;
}

const PRIMARY_COLOR = '#013364';
const SUCCESS_COLOR = '#16a34a';
const DANGER_COLOR = '#dc2626';

const SIZE_TITLE = 20;
const SIZE_HEADING = 14;
const SIZE_SUBHEADING = 12;
const SIZE_BODY = 10;
const SIZE_SMALL = 9;

const ROW_HEIGHT = 18;
const TOP_ROWS = 10;

const MONTHS = [
	'Januar',
	'Februar',
	'März',
	'April',
	'Mai',
	'Juni',
	'Juli',
	'August',
	'September',
	'Oktober',
	'November',
	'Dezember'
];

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
	office: 'Büro',
	travel: 'Reisen',
	equipment: 'Ausrüstung',
	software: 'Software',
	marketing: 'Marketing',
	insurance: 'Versicherung',
	tax: 'Steuern',
	other: 'Sonstiges'
};

const money = (amount: number) => formatMoney(rappen(amount));

/** "2h 30m", "2h", "45m". */
export function formatStatementDuration(minutes: number): string {
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	if (hours === 0) return `${rest}m`;
	return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

function heading(doc: Pdf, text: string, y: number, size = SIZE_HEADING, color = PRIMARY_COLOR) {
	doc.fillColor(color).font(FONT_BOLD).fontSize(size).text(text, MARGIN_LEFT, y);
	return doc.y + 15;
}

interface Column {
	header: string;
	width: number;
	align?: 'left' | 'right';
}

/** One-line cells: a long name is cut off instead of running into the next row. */
function cell(
	doc: Pdf,
	text: string,
	x: number,
	y: number,
	column: Column,
	align: 'left' | 'right'
) {
	doc.text(text, x, y, {
		width: column.width - 10,
		align,
		height: SIZE_SMALL + 3,
		ellipsis: true
	});
}

function tableHeader(doc: Pdf, y: number, columns: readonly Column[]): number {
	const width = columns.reduce((sum, c) => sum + c.width, 0);
	doc.fillColor(LIGHT_GRAY).rect(MARGIN_LEFT, y, width, 20).fill();
	doc.fillColor(TEXT_COLOR).font(FONT_BOLD).fontSize(SIZE_SMALL);
	let x = MARGIN_LEFT + 5;
	columns.forEach((column, i) => {
		cell(doc, column.header, x, y + 5, column, i === 0 ? 'left' : 'right');
		x += column.width;
	});
	return y + 22;
}

function tableRows(
	doc: Pdf,
	y: number,
	columns: readonly Column[],
	rows: readonly (readonly string[])[]
): number {
	const width = columns.reduce((sum, c) => sum + c.width, 0);
	doc.font(FONT).fontSize(SIZE_SMALL);
	rows.forEach((row, index) => {
		if (index % 2 === 1) doc.fillColor(ROW_STRIPE).rect(MARGIN_LEFT, y, width, ROW_HEIGHT).fill();
		doc.fillColor(TEXT_COLOR);
		let x = MARGIN_LEFT + 5;
		columns.forEach((column, i) => {
			cell(doc, row[i] ?? '', x, y + 4, column, i === 0 ? 'left' : 'right');
			x += column.width;
		});
		y += ROW_HEIGHT;
	});
	return y;
}

function totalRow(doc: Pdf, y: number, columns: readonly Column[], cells: readonly string[]) {
	const width = columns.reduce((sum, c) => sum + c.width, 0);
	doc.fillColor(LIGHT_GRAY).rect(MARGIN_LEFT, y, width, 22).fill();
	doc.fillColor(TEXT_COLOR).font(FONT_BOLD).fontSize(SIZE_SMALL);
	let x = MARGIN_LEFT + 5;
	columns.forEach((column, i) => {
		cell(doc, cells[i] ?? '', x, y + 6, column, i === 0 ? 'left' : 'right');
		x += column.width;
	});
	return y + 30;
}

function renderSummaryBox(doc: Pdf, statement: FinancialStatement, y: number): number {
	const height = 100;
	const padding = 20;
	const column = (CONTENT_WIDTH - padding * 2) / 3;
	doc.fillColor(LIGHT_GRAY).rect(MARGIN_LEFT, y, CONTENT_WIDTH, height).fill();
	doc.strokeColor(BORDER_COLOR).lineWidth(1).rect(MARGIN_LEFT, y, CONTENT_WIDTH, height).stroke();

	const { revenue, expenses, result } = statement.profitLoss;
	const figures = [
		{ label: 'Einnahmen', value: money(revenue), color: TEXT_COLOR },
		{ label: 'Ausgaben', value: money(expenses), color: TEXT_COLOR },
		{
			label: result >= 0 ? 'Gewinn' : 'Verlust',
			value: money(Math.abs(result)),
			color: result >= 0 ? SUCCESS_COLOR : DANGER_COLOR
		}
	];
	figures.forEach((figure, i) => {
		const x = MARGIN_LEFT + padding + column * i;
		doc
			.fillColor(TEXT_COLOR)
			.font(FONT)
			.fontSize(SIZE_SMALL)
			.text(figure.label, x, y + padding, { width: column, align: 'center' });
		doc
			.fillColor(figure.color)
			.font(FONT_BOLD)
			.fontSize(SIZE_HEADING)
			.text(figure.value, x, y + padding + 15, { width: column, align: 'center' });
	});
	return y + height;
}

function vatKeyFigure(vat: StatementVat): { label: string; value: string } {
	if (vat.method === 'net_tax_rate') {
		return {
			label: 'MwSt-Schuld (Saldosteuersatz)',
			value: vat.tax === null ? 'nicht berechnet' : money(vat.tax)
		};
	}
	return {
		label: vat.net >= 0 ? 'MwSt-Nettoschuld' : 'MwSt-Guthaben',
		value: money(Math.abs(vat.net))
	};
}

function renderKeyFigures(doc: Pdf, statement: FinancialStatement, y: number): number {
	doc
		.fillColor(TEXT_COLOR)
		.font(FONT_BOLD)
		.fontSize(SIZE_SUBHEADING)
		.text('Kennzahlen', MARGIN_LEFT, y);
	y = doc.y + 10;
	const figures = [
		{ label: 'Bezahlte Rechnungen', value: String(statement.paidInvoiceCount) },
		{ label: 'Erfasste Ausgaben', value: String(statement.expenseCount) },
		...(statement.vat ? [vatKeyFigure(statement.vat)] : []),
		{ label: 'Geleistete Stunden', value: formatStatementDuration(statement.time.totalMinutes) },
		{
			label: 'Fakturierbare Stunden',
			value: formatStatementDuration(statement.time.billableMinutes)
		}
	];
	for (const figure of figures) {
		doc.font(FONT).fontSize(SIZE_BODY).fillColor(TEXT_COLOR);
		doc.text(`${figure.label}: `, MARGIN_LEFT, y, { continued: true });
		doc.font(FONT_BOLD).text(figure.value);
		y = doc.y + 2;
	}
	return y;
}

function renderTitlePage(doc: Pdf, input: FinancialStatementPdfInput): void {
	const { statement, organisation, logo } = input;
	let y = MARGIN_TOP;
	if (logo && drawLogo(doc, logo, MARGIN_LEFT, y, [100, 80])) y += 100;
	doc
		.fillColor(PRIMARY_COLOR)
		.font(FONT_BOLD)
		.fontSize(SIZE_TITLE)
		.text(organisation.name, MARGIN_LEFT, y, { width: CONTENT_WIDTH });
	y = doc.y + 10;
	doc.fillColor(TEXT_COLOR).font(FONT).fontSize(SIZE_BODY);
	doc.text(organisation.street ?? '', MARGIN_LEFT, y);
	doc.text(`${organisation.postalCode} ${organisation.city}`);
	y = doc.y + 30;

	doc
		.fillColor(PRIMARY_COLOR)
		.font(FONT_BOLD)
		.fontSize(SIZE_TITLE + 4)
		.text(`Jahresabschluss ${statement.year}`, MARGIN_LEFT, y, {
			width: CONTENT_WIDTH,
			align: 'center'
		});
	y = doc.y + 10;
	doc
		.fillColor(TEXT_COLOR)
		.font(FONT)
		.fontSize(SIZE_BODY)
		.text(
			`Geschäftsjahr: 01. Januar ${statement.year} bis 31. Dezember ${statement.year}`,
			MARGIN_LEFT,
			y,
			{
				width: CONTENT_WIDTH,
				align: 'center'
			}
		);
	y = renderSummaryBox(doc, statement, doc.y + 50);
	renderKeyFigures(doc, statement, y + 30);

	const generated = new Intl.DateTimeFormat('de-CH', {
		timeZone: SWISS_TIME_ZONE,
		day: '2-digit',
		month: 'long',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	}).format(input.generatedAt);
	doc
		.fillColor(MUTED_COLOR)
		.font(FONT)
		.fontSize(SIZE_SMALL)
		.text(`Erstellt am: ${generated}`, MARGIN_LEFT, PAGE_HEIGHT - MARGIN_BOTTOM - 20, {
			width: CONTENT_WIDTH,
			align: 'center',
			lineBreak: false
		});
}

function renderProfitLoss(doc: Pdf, statement: FinancialStatement): void {
	let y = heading(doc, 'Erfolgsrechnung', MARGIN_TOP);
	const columns: Column[] = [
		{ header: 'Monat', width: 120 },
		{ header: 'Einnahmen', width: 100 },
		{ header: 'Ausgaben', width: 100 },
		{ header: 'Ergebnis', width: 100 },
		{ header: 'Rechnungen', width: 75 }
	];
	y = tableHeader(doc, y, columns);
	y = tableRows(
		doc,
		y,
		columns,
		statement.monthly.map((month, i) => [
			MONTHS[i] ?? '',
			money(month.revenue),
			money(month.expenses),
			money(month.revenue - month.expenses),
			String(month.invoiceCount)
		])
	);
	const { revenue, expenses, result } = statement.profitLoss;
	totalRow(doc, y, columns, [
		'Total',
		money(revenue),
		money(expenses),
		money(result),
		String(statement.paidInvoiceCount)
	]);
}

const BASIS_LABEL = {
	agreed: 'Abrechnung nach Rechnungsdatum (vereinbart)',
	received: 'Abrechnung nach Zahlungseingang (vereinnahmt)'
} as const;

function renderEffectiveVat(
	doc: Pdf,
	vat: Extract<StatementVat, { method: 'effective' }>,
	y: number
) {
	y = heading(doc, 'Eingenommene MwSt (auf Rechnungen)', y, SIZE_SUBHEADING, TEXT_COLOR);
	const columns: Column[] = [
		{ header: 'MwSt-Satz', width: 150 },
		{ header: 'Basis (netto)', width: 120 },
		{ header: 'MwSt-Betrag', width: 120 }
	];
	y = tableHeader(doc, y, columns);
	y = tableRows(
		doc,
		y,
		columns,
		vat.collected.map((c) => [formatVatRate(c.rate), money(c.base), money(c.amount)])
	);
	y = totalRow(doc, y, columns, ['Total eingenommen', '', money(vat.totalCollected)]);

	y = heading(doc, 'Bezahlte MwSt (auf Ausgaben)', y, SIZE_SUBHEADING, TEXT_COLOR);
	doc
		.fillColor(TEXT_COLOR)
		.font(FONT)
		.fontSize(SIZE_BODY)
		.text(`Vorsteuer auf Ausgaben: ${money(vat.paidOnExpenses)}`, MARGIN_LEFT, y);
	y = heading(doc, 'MwSt-Nettoposition', doc.y + 30, SIZE_SUBHEADING, TEXT_COLOR);

	const debt = vat.net >= 0;
	doc
		.font(FONT_BOLD)
		.fontSize(SIZE_HEADING)
		.fillColor(debt ? DANGER_COLOR : SUCCESS_COLOR)
		.text(
			`${debt ? 'MwSt-Schuld (zu zahlen)' : 'MwSt-Guthaben'}: ${money(Math.abs(vat.net))}`,
			MARGIN_LEFT,
			y
		);
	doc
		.font(FONT)
		.fontSize(SIZE_SMALL)
		.fillColor(TEXT_COLOR)
		.text(
			`Berechnung: ${money(vat.totalCollected)} (eingenommen) - ${money(vat.paidOnExpenses)} (bezahlt) = ${money(vat.net)}`,
			MARGIN_LEFT,
			doc.y + 12
		);
}

function renderNetTaxVat(
	doc: Pdf,
	vat: Extract<StatementVat, { method: 'net_tax_rate' }>,
	y: number
) {
	doc.fillColor(TEXT_COLOR).font(FONT).fontSize(SIZE_BODY);
	doc.text(`Umsatz inkl. MwSt: ${money(vat.revenue)}`, MARGIN_LEFT, y);
	doc.text(
		`Saldosteuersatz: ${vat.rates.map(formatVatRate).join(' und ')}`,
		MARGIN_LEFT,
		doc.y + 4
	);
	y = doc.y + 20;
	if (vat.tax === null) {
		doc.text(
			'Mit zwei Saldosteuersätzen muss der Umsatz je Satz aufgeteilt werden. Diese Aufteilung ist nicht erfasst, die geschuldete MwSt wird deshalb hier nicht berechnet.',
			MARGIN_LEFT,
			y,
			{ width: CONTENT_WIDTH }
		);
		return;
	}
	doc
		.font(FONT_BOLD)
		.fontSize(SIZE_HEADING)
		.fillColor(DANGER_COLOR)
		.text(`MwSt-Schuld (zu zahlen): ${money(vat.tax)}`, MARGIN_LEFT, y);
	doc
		.font(FONT)
		.fontSize(SIZE_SMALL)
		.fillColor(TEXT_COLOR)
		.text(
			'Vorsteuer auf Ausgaben wird beim Saldosteuersatz nicht abgezogen.',
			MARGIN_LEFT,
			doc.y + 12
		);
}

function renderVat(doc: Pdf, vat: StatementVat): void {
	let y = heading(doc, 'MwSt-Abrechnung', MARGIN_TOP);
	doc
		.fillColor(MUTED_COLOR)
		.font(FONT)
		.fontSize(SIZE_SMALL)
		.text(BASIS_LABEL[vat.basis], MARGIN_LEFT, y);
	y = doc.y + 15;
	if (vat.method === 'effective') renderEffectiveVat(doc, vat, y);
	else renderNetTaxVat(doc, vat, y);
}

function renderRevenue(doc: Pdf, statement: FinancialStatement): void {
	let y = heading(doc, 'Einnahmen nach Kunden', MARGIN_TOP);
	const clientColumns: Column[] = [
		{ header: 'Kunde', width: 200 },
		{ header: 'Rechnungen', width: 80 },
		{ header: 'Umsatz', width: 120 }
	];
	y = tableHeader(doc, y, clientColumns);
	y = tableRows(
		doc,
		y,
		clientColumns,
		statement.revenueByClient
			.slice(0, TOP_ROWS)
			.map((c) => [c.clientName, String(c.invoiceCount), money(c.revenue)])
	);

	y = heading(doc, 'Einnahmen nach Artikel/Dienstleistung', y + 30);
	const itemColumns: Column[] = [
		{ header: 'Artikel/Dienstleistung', width: 200 },
		{ header: 'Menge', width: 80 },
		{ header: 'Umsatz', width: 120 }
	];
	y = tableHeader(doc, y, itemColumns);
	tableRows(
		doc,
		y,
		itemColumns,
		statement.revenueByItem
			.slice(0, TOP_ROWS)
			.map((i) => [i.name, formatQuantityNumber(i.quantity), money(i.revenue)])
	);
}

function renderExpenses(doc: Pdf, statement: FinancialStatement): void {
	let y = heading(doc, 'Ausgaben nach Kategorie', MARGIN_TOP);
	const columns: Column[] = [
		{ header: 'Kategorie', width: 180 },
		{ header: 'Anzahl', width: 80 },
		{ header: 'Betrag', width: 120 },
		{ header: 'MwSt', width: 100 }
	];
	y = tableHeader(doc, y, columns);
	y = tableRows(
		doc,
		y,
		columns,
		statement.expensesByCategory.map((c) => [
			CATEGORY_LABELS[c.category],
			String(c.expenseCount),
			money(c.amount),
			money(c.vatAmount)
		])
	);
	totalRow(doc, y, columns, [
		'Total',
		String(statement.expenseCount),
		money(statement.expensesByCategory.reduce((sum, c) => sum + c.amount, 0)),
		money(statement.expensesByCategory.reduce((sum, c) => sum + c.vatAmount, 0))
	]);
}

function renderTime(doc: Pdf, statement: FinancialStatement): void {
	const { time } = statement;
	let y = heading(doc, 'Zeiterfassung', MARGIN_TOP);
	const figures = [
		{ label: 'Gesamte erfasste Zeit', value: formatStatementDuration(time.totalMinutes) },
		{ label: 'Fakturierbare Zeit', value: formatStatementDuration(time.billableMinutes) },
		{
			label: 'Nicht fakturierbare Zeit',
			value: formatStatementDuration(time.totalMinutes - time.billableMinutes)
		},
		{ label: 'Fakturierbarer Wert', value: money(time.billableValue) }
	];
	for (const figure of figures) {
		doc.font(FONT).fontSize(SIZE_BODY).fillColor(TEXT_COLOR);
		doc.text(`${figure.label}: `, MARGIN_LEFT, y, { continued: true });
		doc.font(FONT_BOLD).text(figure.value);
		y = doc.y + 2;
	}
	y = heading(doc, 'Zeit nach Projekt (Top 10)', y + 20, SIZE_SUBHEADING);
	const columns: Column[] = [
		{ header: 'Projekt', width: 180 },
		{ header: 'Gesamt', width: 80 },
		{ header: 'Fakturierbar', width: 80 },
		{ header: 'Nicht fakt.', width: 80 },
		{ header: 'Wert', width: 75 }
	];
	y = tableHeader(doc, y, columns);
	tableRows(
		doc,
		y,
		columns,
		time.byProject
			.slice(0, TOP_ROWS)
			.map((p) => [
				p.name,
				formatStatementDuration(p.totalMinutes),
				formatStatementDuration(p.billableMinutes),
				formatStatementDuration(p.totalMinutes - p.billableMinutes),
				money(p.billableValue)
			])
	);
}

/** The old app's statement, section for section; without VAT liability the VAT page drops out. */
export async function renderFinancialStatementPdf(
	input: FinancialStatementPdfInput
): Promise<Result<Uint8Array>> {
	const { statement } = input;
	const doc = new PDFDocument({
		size: 'A4',
		margins: { top: MARGIN_TOP, bottom: MARGIN_BOTTOM, left: MARGIN_LEFT, right: MARGIN_RIGHT },
		bufferPages: true,
		info: { Title: `Jahresabschluss ${statement.year}`, Producer: 'Offertio' }
	});

	renderTitlePage(doc, input);
	doc.addPage();
	renderProfitLoss(doc, statement);
	if (statement.vat) {
		doc.addPage();
		renderVat(doc, statement.vat);
	}
	doc.addPage();
	renderRevenue(doc, statement);
	doc.addPage();
	renderExpenses(doc, statement);
	if (statement.time.totalMinutes > 0) {
		doc.addPage();
		renderTime(doc, statement);
	}
	renderPageNumbers(doc);
	return ok(await finish(doc));
}
