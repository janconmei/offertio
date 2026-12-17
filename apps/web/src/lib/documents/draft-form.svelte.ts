import { beforeNavigate, goto, invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import { api, ApiError } from '$lib/api/client';
import type { ApiDocument, CatalogItem, DocumentLine, DocumentWithLines } from '$lib/api/types';
import type { EditableLine } from '$lib/components/documents/LineEditor.svelte';
import { confirmDialog } from '$lib/confirm/confirm.svelte';
import { DOCUMENT_TYPE_LABELS, rappenToInput } from '$lib/format';
import { catalogItemFromLine } from './catalog-picker';
import { draftPayload, validPaymentTerms } from './draft-payload';
import { showFinalizeError } from '$lib/setup/finalize-hint';

function toEditable(line: DocumentLine): EditableLine {
	return {
		key: line.id,
		id: line.id,
		name: line.name,
		description: line.description ?? '',
		quantity: String(line.quantity),
		unit: line.unit,
		unitPrice: rappenToInput(line.unitPrice),
		discountPct: line.discountPct === null ? '' : String(line.discountPct),
		vatRate: String(line.vatRate),
		lineTotal: line.lineTotal,
		stale: false,
		catalogItemId: line.catalogItemId,
		projectId: line.projectId
	};
}

/**
 * The state of one open draft and its autosave, shared by the direct editor and
 * the guided flow. Holds the fields as typed; the loaded data only seeds them.
 */
export class DraftForm {
	readonly priced: boolean;
	readonly withVat: boolean;

	document = $state() as ApiDocument;
	lines = $state<EditableLine[]>([]);
	issueDate = $state('');
	validUntil = $state('');
	paymentTermsDays = $state('');
	deliveryDate = $state('');
	intro = $state('');
	notes = $state('');
	terms = $state('');
	discountPct = $state('');
	discountName = $state('');

	saveState = $state<'saved' | 'dirty' | 'saving' | 'error'>('saved');
	saveError = $state<string | null>(null);
	finalizing = $state(false);

	readonly incompleteLines = $derived(this.lines.filter((l) => l.name.trim() === ''));
	readonly blocked = $derived(this.saveState !== 'saved' && this.incompleteLines.length > 0);
	/** The header only says the state; the reason appears where it can be fixed. */
	readonly saveProblem = $derived(
		this.blocked
			? 'Bitte jeder Position eine Bezeichnung geben, sonst wird nichts gespeichert.'
			: this.saveState === 'error'
				? (this.saveError ?? 'Speichern fehlgeschlagen.')
				: null
	);

	#timer: ReturnType<typeof setTimeout> | null = null;
	#inFlight: Promise<boolean> | null = null;
	// Set once the user confirmed leaving, so the navigation it starts is not asked about again.
	#leaving = false;

	constructor(initial: { document: ApiDocument; lines: DocumentLine[] }) {
		const document = initial.document;
		this.priced = document.type !== 'delivery_note';
		this.withVat = document.vatEnabled;
		this.document = document;
		this.lines = initial.lines.map(toEditable);
		this.issueDate = document.issueDate;
		this.validUntil = document.type === 'offer' ? document.validUntil : '';
		this.paymentTermsDays = document.type === 'invoice' ? String(document.paymentTermsDays) : '';
		this.deliveryDate = document.type === 'delivery_note' ? document.deliveryDate : '';
		this.intro = document.intro ?? '';
		this.notes = document.notes ?? '';
		this.terms = document.terms ?? '';
		this.discountPct = document.discountPct === null ? '' : String(document.discountPct);
		this.discountName = document.discountName ?? '';
	}

	get type() {
		return this.document.type;
	}

	/**
	 * The server answers in the order the lines were sent. Rows are matched by the
	 * keys captured at send time, so a row added or moved while the save was in
	 * flight keeps its own identity.
	 */
	#applyResponse(result: DocumentWithLines, sentKeys: string[]) {
		this.document = result.document;
		const savedByKey = new Map(sentKeys.map((key, i) => [key, result.lines[i]]));
		this.lines = this.lines.map((local) => {
			const saved = savedByKey.get(local.key);
			return saved ? { ...local, id: saved.id, lineTotal: saved.lineTotal, stale: false } : local;
		});
	}

	save = async (): Promise<boolean> => {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		// A save already running carries the current state closely enough; join it.
		if (this.#inFlight) return this.#inFlight;
		if (this.incompleteLines.length > 0) {
			this.saveState = 'error';
			this.saveError = 'Bitte jeder Position eine Bezeichnung geben.';
			return false;
		}
		this.saveState = 'saving';
		const sentKeys = this.lines.map((l) => l.key);
		const body = draftPayload(this, { priced: this.priced, withVat: this.withVat });
		this.#inFlight = (async () => {
			try {
				const result = await api.patch<DocumentWithLines>(`/documents/${this.document.id}`, body);
				this.#applyResponse(result, sentKeys);
				if (this.saveState === 'saving') this.saveState = 'saved';
				this.saveError = null;
				return true;
			} catch (e) {
				this.saveState = 'error';
				this.saveError = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
				return false;
			} finally {
				this.#inFlight = null;
				// Typing during a slow save: its timer joined the running save and was spent,
				// so nothing else would send the newer state.
				if (this.saveState === 'dirty' && !this.#timer) this.markDirty();
			}
		})();
		return this.#inFlight;
	};

	markDirty = () => {
		this.saveState = 'dirty';
		if (this.#timer) clearTimeout(this.#timer);
		// Autosave waits until every line has a name; an unnamed line would be dropped.
		if (this.incompleteLines.length > 0) return;
		this.#timer = setTimeout(() => void this.save(), 800);
	};

	/** Saves until nothing is pending: a joined save may leave newer edits unsent. */
	flush = async (): Promise<boolean> => {
		while (this.saveState !== 'saved') if (!(await this.save())) return false;
		return true;
	};

	/**
	 * Leaving the page: flush a pending autosave; refuse to leave silently with
	 * unsaved work. Call during component setup. A change of the query alone stays
	 * on the page and in this form, so a step change of the guided flow passes.
	 */
	guardLeaving() {
		beforeNavigate((navigation) => {
			if (this.#leaving) return;
			if (navigation.to?.url.pathname === navigation.from?.url.pathname) return;
			if (this.#timer) {
				clearTimeout(this.#timer);
				this.#timer = null;
				// The next page may already have read the old state.
				void this.save().then(() => invalidateAll());
				return;
			}
			if (this.saveState === 'saved' || this.saveState === 'saving') return;
			navigation.cancel();
			// Closing the tab: cancel() makes the browser ask, nothing else can run here.
			if (navigation.type === 'leave' || !navigation.to) return;
			const target = navigation.to.url;
			void confirmDialog({
				title: 'Ungespeicherte Änderungen verwerfen?',
				description: 'Mindestens eine Änderung wurde nicht gespeichert.',
				confirmLabel: 'Verlassen',
				destructive: true
			}).then((ok) => {
				if (!ok) return;
				this.#leaving = true;
				if (target.origin === location.origin) void goto(target);
				else location.assign(target.href);
			});
		});
	}

	get pdfUrl() {
		return `/api/v1/documents/${this.document.id}/pdf`;
	}

	preview = async () => {
		if (!(await this.flush())) return;
		window.open(this.pdfUrl, '_blank', 'noopener');
	};

	/** Asks first; true once the document has its number. */
	finalize = async (): Promise<boolean> => {
		if (this.lines.length === 0) return false;
		if (this.type === 'invoice' && !validPaymentTerms(this.paymentTermsDays)) {
			toast.error('Bitte bei der Zahlungsfrist ganze Tage von 0 bis 365 eingeben.');
			return false;
		}
		if (!(await this.flush())) return false;
		const label = DOCUMENT_TYPE_LABELS[this.type];
		const ok = await confirmDialog({
			title: `${label} finalisieren?`,
			description: 'Das Dokument erhält eine Nummer und lässt sich danach nicht mehr ändern.',
			confirmLabel: 'Finalisieren'
		});
		if (!ok) return false;
		this.finalizing = true;
		try {
			await api.post(`/documents/${this.document.id}/finalize`);
			toast.success(`${label} finalisiert`);
			return true;
		} catch (e) {
			showFinalizeError(e, 'Finalisieren fehlgeschlagen');
			this.finalizing = false;
			return false;
		}
	};

	/** Keeps the line and remembers the new article as its origin. */
	saveLineToCatalog = async (line: EditableLine, defaultVatRate: number) => {
		const body = catalogItemFromLine(line, { withVat: this.withVat, defaultVatRate });
		if (!body) {
			toast.error('Bitte zuerst eine Bezeichnung und einen gültigen Preis eingeben.');
			return;
		}
		try {
			const item = await api.post<CatalogItem>('/catalog-items', body);
			line.catalogItemId = item.id;
			this.markDirty();
			toast.success(`«${item.name}» in Artikel gespeichert`);
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen');
		}
	};

	onTimeImported = (result: DocumentWithLines) => {
		this.document = result.document;
		this.lines = result.lines.map(toEditable);
		this.saveState = 'saved';
	};
}
