/**
 * Shapes as /api/v1 returns them (JSON of the core entities). Kept by hand and small;
 * the OpenAPI document at /api/v1/openapi.json is the source of truth.
 */
export interface Client {
	id: string;
	type: 'individual' | 'company';
	name: string;
	companyName: string | null;
	firstName: string | null;
	lastName: string | null;
	street: string | null;
	postalCode: string;
	city: string;
	country: string;
	email: string | null;
	phone: string | null;
	website: string | null;
	vatNumber: string | null;
	notes: string | null;
	tags: string[];
	language: 'de' | 'fr' | 'it' | 'en' | null;
	defaultHourlyRate: number | null;
	defaultPaymentTermsDays: number | null;
	defaultDiscountPct: number | null;
	defaultDiscountName: string | null;
	createdAt: string;
	updatedAt: string;
	deletedAt: string | null;
}

export interface ContactPerson {
	id: string;
	clientId: string;
	firstName: string;
	lastName: string;
	role: string | null;
	email: string | null;
	phone: string | null;
	isPrimary: boolean;
}

export interface Activity {
	id: string;
	type: 'system' | 'note' | 'call' | 'meeting';
	content: string;
	occurredAt: string;
	documentId: string | null;
}

export interface FollowUp {
	id: string;
	clientId: string;
	dueOn: string;
	description: string;
	status: 'pending' | 'done' | 'skipped';
	documentId: string | null;
}

export interface Pipeline {
	id: string;
	clientId: string;
	title: string;
	projectId: string | null;
	status: 'draft' | 'in_progress' | 'completed' | 'needs_attention';
	archivedAt: string | null;
	createdAt: string;
	deletedAt: string | null;
}

export interface DocumentBase {
	id: string;
	pipelineId: string;
	type: 'offer' | 'invoice' | 'delivery_note' | 'credit_note';
	status: string;
	number: string | null;
	issueDate: string;
	language: string;
	intro: string | null;
	notes: string | null;
	terms: string | null;
	discountPct: number | null;
	discountName: string | null;
	vatEnabled: boolean;
	subtotal: number;
	discountAmount: number;
	vatTotal: number;
	roundingAmount: number;
	total: number;
	vatBreakdown: { rate: number; base: number; amount: number }[];
	sourceDocumentId: string | null;
	finalizedAt: string | null;
	sentAt: string | null;
	pdfFileId: string | null;
	createdAt: string;
	updatedAt: string;
	deletedAt: string | null;
}

export type ApiDocument = DocumentBase &
	(
		| { type: 'offer'; validUntil: string; acceptedAt: string | null; rejectedAt: string | null }
		| {
				type: 'invoice';
				dueDate: string;
				paymentTermsDays: number;
				qrReferenceType: string | null;
				qrReference: string | null;
		  }
		| { type: 'delivery_note'; deliveryDate: string; deliveredAt: string | null }
		| { type: 'credit_note'; correctsDocumentId: string }
	);

export interface DocumentLine {
	id: string;
	documentId: string;
	position: number;
	name: string;
	description: string | null;
	quantity: number;
	unit: string;
	unitPrice: number | null;
	discountPct: number | null;
	vatRate: number;
	lineTotal: number;
	catalogItemId: string | null;
	projectId: string | null;
}

export interface DocumentWithLines {
	document: ApiDocument;
	lines: DocumentLine[];
}

export interface PipelineWithDocuments {
	pipeline: Pipeline;
	documents: ApiDocument[];
}

export interface PipelineDetail extends PipelineWithDocuments {
	lines: DocumentLine[];
	payments: Payment[];
	reminders: Reminder[];
}

export interface Payment {
	id: string;
	documentId: string;
	amount: number;
	paidOn: string;
	method: 'bank' | 'cash' | 'twint' | 'other' | null;
	reference: string | null;
	note: string | null;
}

export interface PaymentResult {
	payment: Payment;
	invoice: ApiDocument;
}

export interface Reminder {
	id: string;
	documentId: string;
	level: 1 | 2 | 3;
	issuedOn: string;
	dueOn: string;
	fee: number | null;
	text: string;
	sentAt: string | null;
}

export interface CatalogItem {
	id: string;
	name: string;
	description: string | null;
	type: 'product' | 'service';
	unit: string;
	unitPrice: number;
	vatRate: number;
	sku: string | null;
	isActive: boolean;
	createdAt: string;
	updatedAt: string;
	deletedAt: string | null;
}

export interface Project {
	id: string;
	clientId: string | null;
	name: string;
	description: string | null;
	hourlyRate: number;
	budgetHours: number | null;
	isActive: boolean;
	color: string | null;
	deletedAt: string | null;
}

export interface Task {
	id: string;
	projectId: string;
	name: string;
	description: string | null;
	isCompleted: boolean;
	deletedAt: string | null;
}

export interface TimeEntry {
	id: string;
	projectId: string;
	taskId: string | null;
	date: string;
	startTime: string | null;
	endTime: string | null;
	durationMinutes: number;
	description: string | null;
	isBillable: boolean;
	documentLineId: string | null;
	deletedAt: string | null;
}

export interface Timer {
	id: string;
	projectId: string;
	taskId: string | null;
	description: string | null;
	startedAt: string;
}

export interface RunningTimerView {
	timer: Timer | null;
	project: Project | null;
	task: Task | null;
}

export interface YearStatisticsRow {
	projectId: string;
	/** 1 to 12. */
	month: number;
	minutes: number;
	/** Billable minutes at the project rate, in Rappen. */
	value: number;
	entryCount: number;
}

export interface TimeYearStatistics {
	year: number;
	rows: YearStatisticsRow[];
}

export interface Expense {
	id: string;
	category: string;
	vendor: string;
	description: string;
	amount: number;
	vatAmount: number | null;
	date: string;
	receiptFileId: string | null;
	projectId: string | null;
	isRecurring: boolean;
	isPaused: boolean;
	recurrenceInterval: 'weekly' | 'monthly' | 'quarterly' | 'yearly' | null;
	recurrenceEndDate: string | null;
	parentExpenseId: string | null;
	createdAt: string;
	updatedAt: string;
	deletedAt: string | null;
}

export interface ExpenseBucket {
	total: number;
	count: number;
}

export interface ExpenseOverview {
	year: number;
	months: { month: number; all: ExpenseBucket; recurring: ExpenseBucket; oneTime: ExpenseBucket }[];
	templates: { expense: Expense; monthlyEquivalent: number; nextDue: string | null }[];
	activeTemplates: number;
	monthlyRecurring: number;
}

export interface Organisation {
	id: string;
	name: string;
	street: string;
	postalCode: string;
	city: string;
	country: string;
	email: string;
	phone: string | null;
	website: string | null;
	iban: string | null;
	ibanKind: 'iban' | 'qr_iban' | null;
	logoFileId: string | null;
	vatLiable: boolean;
	vatNumber: string | null;
	vatMethod: 'effective' | 'net_tax_rate' | null;
	netTaxRates: number[] | null;
	vatAccountingBasis: 'agreed' | 'received' | null;
	defaultVatRate: number;
	defaultPaymentTermsDays: number;
	roundTotalTo5: boolean;
	language: string;
	pdfSenderNameFormat: 'company' | 'company_and_name' | 'name';
	pdfQrCreditorFormat: 'company' | 'company_and_name' | 'name';
	onboardingCompletedAt: string | null;
}

export type SetupStepId =
	'willkommen' | 'firma' | 'logo' | 'bezahlung' | 'mwst' | 'texte' | 'loslegen';

export interface SetupItem {
	id: 'company' | 'email' | 'address' | 'iban' | 'vat';
	step: SetupStepId;
	label: string;
	done: boolean;
}

export interface SetupProgress {
	items: SetupItem[];
	done: number;
	total: number;
	complete: boolean;
	steps: { id: SetupStepId; status: 'done' | 'open'; required: boolean }[];
	resumeStep: SetupStepId;
	canEdit: boolean;
	autoShow: boolean;
	onboardingCompletedAt: string | null;
}

export interface SetupView {
	progress: SetupProgress;
	suggestions: Record<string, string>;
}

/** Everything the wizard page loads up front. */
export interface SetupWizardData {
	setup: SetupView;
	organisation: Organisation;
	sequences: NumberSequence[];
	me: Member;
	templates: TextTemplate[];
	clients: Client[];
}

export interface Member {
	id: string;
	role: 'owner' | 'admin' | 'member';
	firstName: string | null;
	lastName: string | null;
}

export interface NumberSequence {
	id: string;
	documentType: 'offer' | 'invoice' | 'delivery_note' | 'credit_note';
	prefix: string;
	pattern: string;
	year: number | null;
	nextValue: number;
}

export interface TextTemplate {
	id: string;
	kind: string;
	language: string;
	name: string | null;
	body: string;
}

export interface ImportPreviewTarget {
	project: string;
	task: string;
	/** A rate the file gives for a project it creates, in Rappen. */
	hourlyRate?: number;
	projectId: string | null;
	taskId: string | null;
}

export interface ExportedDocument {
	document: ApiDocument;
	pipelineTitle: string;
	clientName: string;
	lines: DocumentLine[];
	payments: Payment[];
	reminders: Reminder[];
}

export interface ExportDocumentsPage {
	total: number;
	nextPage: number | null;
	pipelines: Pipeline[];
	documents: ExportedDocument[];
}

export interface ExportMasterSection {
	section: 'master';
	organisation: Organisation;
	members: Member[];
	numberSequences: NumberSequence[];
	textTemplates: TextTemplate[];
	clients: Client[];
	contactPersons: ContactPerson[];
	catalogItems: CatalogItem[];
	pipelines: Pipeline[];
	activities: Activity[];
	followUps: FollowUp[];
}

export interface ExportTimeSection {
	section: 'time';
	projects: Project[];
	tasks: Task[];
	timeEntries: TimeEntry[];
}

export interface ExportExpensesSection {
	section: 'expenses';
	expenses: Expense[];
}

/** The JSON file of the time entries; the time import reads it again. */
export interface TimeFile {
	groups: Record<string, { id: string; title: string; hourlyRate: number }>;
	tasks: Record<string, { id: string; title: string; noTask?: boolean; records: unknown[] }>;
	nodes: { id: string; parent?: string }[];
}

export interface ImportPreviewRow {
	/** Line in the file. */
	row: number;
	status: 'ok' | 'duplicate' | 'error';
	label: string;
	errors: { column: string; message: string }[];
	input: Record<string, unknown> | null;
	target: ImportPreviewTarget | null;
}

export interface ImportPreview {
	kind: 'clients' | 'items' | 'expenses' | 'time';
	rowCount: number;
	fileError: string | null;
	rows: ImportPreviewRow[];
}

export interface TrashView {
	clients: Client[];
	catalogItems: CatalogItem[];
	projects: Project[];
	tasks: Task[];
	pipelines: Pipeline[];
	documents: ApiDocument[];
	expenses: Expense[];
	timeEntries: TimeEntry[];
}

export interface AnalyticsReport {
	unit: 'month' | 'year';
	buckets: string[];
	years: number[];
	options: { clients: { id: string; name: string }[]; projects: { id: string; name: string }[] };
	kpis: {
		revenue: number;
		paidInvoices: number;
		hasCreditNotes: boolean;
		outstanding: number;
		openInvoices: number;
		expenses: number;
		minutes: number;
		billableMinutes: number;
		activeProjects: number;
		offers: number;
		offersAccepted: number;
		offersDeclined: number;
	};
	revenue: {
		byBucket: number[];
		byClient: { id: string; name: string; value: number }[];
		byItem: { name: string; value: number }[];
		invoiceStatus: { status: string; count: number }[];
		invoiced: number[];
		paid: number[];
	};
	expenses: {
		byBucket: number[];
		byCategory: { category: string; value: number }[];
		topVendors: { name: string; value: number }[];
	};
	time: { byBucket: number[]; byProject: { id: string; name: string; value: number }[] };
	clients: {
		companies: number;
		individuals: number;
		byRevenue: { id: string; name: string; value: number }[];
	};
	pipeline: {
		funnel: { created: number; sent: number; accepted: number };
		offerStatus: { status: string; count: number }[];
	};
	items: {
		revenue: { name: string; value: number }[];
		usage: { name: string; value: number }[];
		product: number;
		service: number;
	};
}
