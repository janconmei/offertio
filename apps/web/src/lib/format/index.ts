/** Display helpers for the UI (de-CH). Money arrives from the API as integer Rappen. */
export function chf(rappen: number): string {
	const negative = rappen < 0;
	const abs = Math.abs(rappen);
	const francs = Math.floor(abs / 100)
		.toString()
		.replace(/\B(?=(\d{3})+(?!\d))/g, '’');
	const cents = (abs % 100).toString().padStart(2, '0');
	return `${negative ? '-' : ''}CHF ${francs}.${cents}`;
}

/** '2026-03-01' -> '01.03.2026' */
export function date(iso: string | null | undefined): string {
	if (!iso) return '';
	const [y, m, d] = iso.slice(0, 10).split('-');
	return `${d}.${m}.${y}`;
}

export function dateTime(iso: string | null | undefined): string {
	if (!iso) return '';
	const value = new Date(iso);
	return new Intl.DateTimeFormat('de-CH', {
		dateStyle: 'short',
		timeStyle: 'short',
		timeZone: 'Europe/Zurich'
	}).format(value);
}

/** «Erstellt … · Geändert …», the second only if it differs from the first. */
export function createdAndChanged(createdAt: string, updatedAt: string): string {
	const created = dateTime(createdAt);
	const changed = dateTime(updatedAt);
	return changed === created ? `Erstellt ${created}` : `Erstellt ${created} · Geändert ${changed}`;
}

export function hours(minutes: number): string {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	return `${h}:${m.toString().padStart(2, '0')} h`;
}

export function quantity(value: number): string {
	return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, '');
}

/** Form input in CHF (e.g. "1'234.50") -> Rappen. Null when not a number. */
export function parseChf(input: string): number | null {
	const cleaned = input.replace(/[’'\s]/g, '').replace(',', '.');
	if (cleaned === '' || Number.isNaN(Number(cleaned))) return null;
	return Math.round(Number(cleaned) * 100);
}

export function rappenToInput(rappen: number | null | undefined): string {
	if (rappen === null || rappen === undefined) return '';
	return (rappen / 100).toFixed(2);
}

export const UNIT_LABELS: Record<string, string> = {
	piece: 'Stk',
	hour: 'Std',
	day: 'Tage',
	flat: 'Pauschal',
	km: 'km',
	m2: 'm²',
	m3: 'm³',
	kg: 'kg'
};

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
	offer: 'Offerte',
	invoice: 'Rechnung',
	delivery_note: 'Lieferschein',
	credit_note: 'Gutschrift'
};

export const STATUS_LABELS: Record<string, string> = {
	draft: 'Entwurf',
	sent: 'Gesendet',
	accepted: 'Angenommen',
	rejected: 'Abgelehnt',
	expired: 'Abgelaufen',
	cancelled: 'Storniert',
	partially_paid: 'Teilweise bezahlt',
	paid: 'Bezahlt',
	overdue: 'Überfällig',
	delivered: 'Ausgeliefert',
	issued: 'Ausgestellt'
};

export const PIPELINE_STATUS_LABELS: Record<string, string> = {
	draft: 'Entwurf',
	in_progress: 'In Bearbeitung',
	completed: 'Abgeschlossen',
	needs_attention: 'Handlungsbedarf'
};

/** The hour in Zurich, 0 to 23. `format()` would give «08 Uhr» in de-CH, so the part is read. */
function zurichHour(at: Date): number {
	const parts = new Intl.DateTimeFormat('en-GB', {
		hour: '2-digit',
		hourCycle: 'h23',
		timeZone: 'Europe/Zurich'
	}).formatToParts(at);
	return Number(parts.find((part) => part.type === 'hour')?.value ?? 12);
}

/** Greeting by the time of day in Zurich. */
export function greetingFor(at: Date = new Date()): string {
	const hour = zurichHour(at);
	return hour < 11 ? 'Guten Morgen' : hour < 17 ? 'Guten Tag' : 'Guten Abend';
}

/** Today's date in Zurich as yyyy-mm-dd, for the computed overdue and expired states. */
export function todayZurich(): string {
	return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date());
}

interface StatusSource {
	type: string;
	status: string;
	dueDate?: string;
	validUntil?: string;
}

/** overdue and expired are never stored (datenmodell); the UI derives them from the dates. */
export function displayStatus(doc: StatusSource, today = todayZurich()): string {
	if (
		doc.type === 'invoice' &&
		(doc.status === 'sent' || doc.status === 'partially_paid') &&
		doc.dueDate !== undefined &&
		doc.dueDate < today
	)
		return 'overdue';
	if (
		doc.type === 'offer' &&
		doc.status === 'sent' &&
		doc.validUntil !== undefined &&
		doc.validUntil < today
	)
		return 'expired';
	return doc.status;
}

export type BadgeVariant =
	'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' | 'info';

export const STATUS_VARIANT: Record<string, BadgeVariant> = {
	draft: 'outline',
	sent: 'info',
	accepted: 'success',
	rejected: 'destructive',
	expired: 'warning',
	cancelled: 'secondary',
	partially_paid: 'warning',
	paid: 'success',
	overdue: 'destructive',
	delivered: 'success',
	issued: 'success',
	in_progress: 'info',
	completed: 'success',
	needs_attention: 'destructive'
};

export function documentLabel(doc: { type: string; number: string | null }): string {
	return `${DOCUMENT_TYPE_LABELS[doc.type] ?? doc.type} ${doc.number ?? '(Entwurf)'}`;
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
	bank: 'Überweisung',
	cash: 'Bar',
	twint: 'TWINT',
	other: 'Andere'
};

export const REMINDER_LEVEL_LABELS: Record<number, string> = {
	1: 'Zahlungserinnerung',
	2: '1. Mahnung',
	3: '2. Mahnung'
};

/** "1:30", "1.5", "1,5" or "90m" -> minutes. Null when unreadable or zero. */
export function parseDurationToMinutes(input: string): number | null {
	const value = input.trim().toLowerCase();
	if (!value) return null;
	const hm = /^(\d{1,3}):(\d{1,2})$/.exec(value);
	if (hm) return Number(hm[1]) * 60 + Number(hm[2]) || null;
	const minutes = /^(\d+)\s*m(in)?$/.exec(value);
	if (minutes) return Number(minutes[1]) || null;
	const decimal = Number(value.replace(',', '.').replace(/h$/, ''));
	if (Number.isNaN(decimal)) return null;
	return Math.round(decimal * 60) || null;
}

/** 90 -> "1:30" */
export function minutesToInput(minutes: number): string {
	return `${Math.floor(minutes / 60)}:${(minutes % 60).toString().padStart(2, '0')}`;
}

const MONTHS_DE = [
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

/** First and last day of the month containing `iso` (yyyy-mm-dd), plus a label and neighbours. */
export function monthRange(iso: string): {
	from: string;
	to: string;
	label: string;
	previous: string;
	next: string;
} {
	const [y, m] = iso.slice(0, 7).split('-').map(Number) as [number, number];
	const pad = (n: number) => n.toString().padStart(2, '0');
	const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
	const prev = m === 1 ? `${y - 1}-12-01` : `${y}-${pad(m - 1)}-01`;
	const next = m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
	return {
		from: `${y}-${pad(m)}-01`,
		to: `${y}-${pad(m)}-${pad(lastDay)}`,
		label: `${MONTHS_DE[m - 1]} ${y}`,
		previous: prev,
		next
	};
}

export const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
	office: 'Büro',
	travel: 'Reisen',
	equipment: 'Ausrüstung',
	software: 'Software',
	marketing: 'Marketing',
	insurance: 'Versicherung',
	tax: 'Steuern',
	other: 'Sonstiges'
};

export const RECURRENCE_LABELS: Record<string, string> = {
	weekly: 'wöchentlich',
	monthly: 'monatlich',
	quarterly: 'vierteljährlich',
	yearly: 'jährlich'
};

/** A payment reference as it reads on paper: QRR 2+5×5 from the right, SCOR in blocks of four. */
export function formatQrReference(reference: string): string {
	if (reference.startsWith('RF')) return reference.replace(/(.{4})(?=.)/g, '$1 ');
	return reference.replace(/\B(?=(.{5})+$)/g, ' ');
}

/** Paid share of a total in whole percent; rounded down so an open invoice never reads 100. */
export function paymentPercent(paid: number, total: number): number {
	if (total <= 0) return 0;
	return Math.min(100, Math.floor((paid / total) * 100));
}
