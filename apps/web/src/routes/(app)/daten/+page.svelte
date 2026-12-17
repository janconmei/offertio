<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { api, ApiError, type ApiErrorBody } from '$lib/api/client';
	import type {
		CatalogItem,
		Client,
		ExportDocumentsPage,
		ExportExpensesSection,
		ExportMasterSection,
		ExportTimeSection,
		Expense,
		Project,
		Task,
		TimeEntry,
		TimeFile
	} from '$lib/api/types';
	import { todayZurich } from '$lib/format';
	import { resolvePeriod } from '$lib/data/period';
	import {
		DOCUMENT_TYPE_OPTIONS,
		buildFullExport,
		documentCsvRows,
		documentsExportFile,
		documentsExportPath,
		fetchAllDocumentPages,
		selectedDocumentTypes,
		timeCsvRows,
		type DocumentTypeSelection,
		type TimeExportFilter
	} from '$lib/data/export';
	import ImportRow from '$lib/components/data/ImportRow.svelte';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { Download, LoaderCircle } from '@lucide/svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let busy = $state<string | null>(null);
	let importRunning = $state(false);
	const currentYear = todayZurich().slice(0, 4);

	const ALL = 'all';
	const CUSTOM = 'custom';
	/** ALL, a calendar year, or CUSTOM for the two date fields. */
	let periodChoice = $state(ALL);
	let customFrom = $state('');
	let customTo = $state('');
	const period = $derived(
		resolvePeriod(
			periodChoice === ALL
				? { mode: 'all' }
				: periodChoice === CUSTOM
					? { mode: 'custom', from: customFrom, to: customTo }
					: { mode: 'year', year: periodChoice }
		)
	);

	let documentTypes = $state<DocumentTypeSelection>({
		offer: true,
		invoice: true,
		delivery_note: true,
		credit_note: true
	});
	let withLines = $state(true);
	const noDocumentType = $derived(!DOCUMENT_TYPE_OPTIONS.some((o) => documentTypes[o.value]));

	const ALL_PROJECTS = 'all';
	let timeProject = $state(ALL_PROJECTS);
	let billableOnly = $state(false);
	const timeFilter = $derived<TimeExportFilter>({
		projectId: timeProject === ALL_PROJECTS ? null : timeProject,
		billableOnly
	});
	const rangeReversed = $derived(
		periodChoice === CUSTOM && customFrom !== '' && customTo !== '' && customFrom > customTo
	);
	const yearOptions = $derived(data.years.map(String));

	let statementYear = $state(currentYear);

	function download(name: string, content: string | Blob, mime: string) {
		const blob = new Blob([content], { type: mime });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = name;
		document.body.append(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	/** Semicolon-separated with BOM, so Excel in de-CH opens it directly. */
	function csv(rows: Record<string, unknown>[]): string {
		if (rows.length === 0) return '';
		const keys = Object.keys(rows[0]!);
		const cell = (v: unknown) => {
			let s = v === null || v === undefined ? '' : String(v);
			// A leading formula character would execute in Excel; prefix it with an apostrophe.
			if (/^[=+\-@|%\t\r]/.test(s)) s = `'${s}`;
			return /[;"\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
		};
		return (
			'﻿' + [keys.join(';'), ...rows.map((r) => keys.map((k) => cell(r[k])).join(';'))].join('\n')
		);
	}
	const money = (rappen: number | null) => (rappen === null ? '' : (rappen / 100).toFixed(2));

	function saveCsv(label: string, name: string, rows: Record<string, unknown>[]) {
		if (rows.length === 0) {
			toast.info(`Keine ${label} zum Exportieren`);
			return;
		}
		download(name, csv(rows), 'text/csv');
		toast.success(`${label} exportiert (${rows.length})`);
	}

	async function run(label: string, fn: () => Promise<void>) {
		if (busy) return;
		busy = label;
		try {
			await fn();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Export fehlgeschlagen');
		} finally {
			busy = null;
		}
	}

	const exportClients = () =>
		run('clients', async () => {
			const clients = await api.get<Client[]>('/clients');
			saveCsv(
				'Kunden',
				`offertio-kunden-${todayZurich()}.csv`,
				clients.map((c) => ({
					Name: c.name,
					Typ: c.type,
					Strasse: c.street,
					PLZ: c.postalCode,
					Ort: c.city,
					Land: c.country,
					'E-Mail': c.email,
					Telefon: c.phone,
					MWST: c.vatNumber,
					Tags: c.tags.join(', ')
				}))
			);
		});

	const collectDocuments = (filtered: boolean) =>
		fetchAllDocumentPages(
			(path) => api.get<ExportDocumentsPage>(path),
			(page) =>
				filtered
					? documentsExportPath(page, period, selectedDocumentTypes(documentTypes))
					: documentsExportPath(page, null, null)
		);

	const exportDocuments = (format: 'csv' | 'json') =>
		run(`documents-${format}`, async () => {
			if (!period) return;
			const { fileSuffix } = period;
			const { documents } = await collectDocuments(true);
			if (format === 'csv') {
				saveCsv(
					'Dokumente',
					`offertio-dokumente-${fileSuffix}.csv`,
					documentCsvRows(documents, withLines)
				);
				return;
			}
			if (documents.length === 0) {
				toast.info('Keine Dokumente zum Exportieren');
				return;
			}
			download(
				`offertio-dokumente-${fileSuffix}.json`,
				JSON.stringify(
					documentsExportFile(documents, withLines, new Date().toISOString()),
					null,
					2
				),
				'application/json'
			);
			toast.success(`Dokumente exportiert (${documents.length})`);
		});

	const exportAll = () =>
		run('all', async () => {
			const [master, time, expenses, documents] = await Promise.all([
				api.get<ExportMasterSection>('/exports/sections/master'),
				api.get<ExportTimeSection>('/exports/sections/time'),
				api.get<ExportExpensesSection>('/exports/sections/expenses'),
				collectDocuments(false)
			]);
			download(
				`offertio-export-${todayZurich()}.json`,
				JSON.stringify(
					buildFullExport({
						exportedAt: new Date().toISOString(),
						master,
						time,
						expenses,
						documents
					}),
					null,
					2
				),
				'application/json'
			);
			toast.success('Alle Daten exportiert');
		});

	const exportItems = () =>
		run('items', async () => {
			const items = await api.get<CatalogItem[]>('/catalog-items?includeInactive=true');
			saveCsv(
				'Artikel',
				`offertio-artikel-${todayZurich()}.csv`,
				items.map((i) => ({
					Bezeichnung: i.name,
					Beschreibung: i.description,
					Art: i.type,
					Einheit: i.unit,
					Preis: money(i.unitPrice),
					MWST: i.vatRate,
					Artikelnummer: i.sku,
					Aktiv: i.isActive ? 'ja' : 'nein'
				}))
			);
		});

	const exportTime = (format: 'csv' | 'json') =>
		run(`time-${format}`, async () => {
			if (!period) return;
			const { from, to, fileSuffix } = period;
			if (format === 'json') {
				const query = new URLSearchParams({ from, to });
				if (timeFilter.projectId) query.set('projectId', timeFilter.projectId);
				if (timeFilter.billableOnly) query.set('billableOnly', 'true');
				const file = await api.get<TimeFile>(`/exports/time-file?${query}`);
				if (Object.keys(file.tasks).length === 0) {
					toast.info('Keine Zeiteinträge zum Exportieren');
					return;
				}
				// Without indentation: a long history would not fit the import limit otherwise.
				download(`offertio-zeit-${fileSuffix}.json`, JSON.stringify(file), 'application/json');
				toast.success('Zeiteinträge exportiert');
				return;
			}
			const [entries, projects, tasks] = await Promise.all([
				api.get<TimeEntry[]>(`/time-entries?from=${from}&to=${to}`),
				api.get<Project[]>('/projects'),
				api.get<Task[]>('/tasks')
			]);
			saveCsv(
				'Zeiteinträge',
				`offertio-zeit-${fileSuffix}.csv`,
				timeCsvRows(entries, projects, tasks, timeFilter)
			);
		});

	const exportExpenses = () =>
		run('expenses', async () => {
			if (!period) return;
			const { from, to, fileSuffix } = period;
			const expenses = await api.get<Expense[]>(`/expenses?from=${from}&to=${to}`);
			saveCsv(
				'Ausgaben',
				`offertio-ausgaben-${fileSuffix}.csv`,
				expenses
					.filter((e) => !e.isRecurring)
					.map((e) => ({
						Datum: e.date,
						Lieferant: e.vendor,
						Beschreibung: e.description,
						Kategorie: e.category,
						Betrag: money(e.amount),
						MWST: money(e.vatAmount)
					}))
			);
		});

	const exportStatement = () =>
		run('statement', async () => {
			const year = statementYear;
			const response = await fetch(`/api/v1/reports/financial-statement/${year}/pdf`);
			if (!response.ok) {
				const body = (await response.json().catch(() => null)) as ApiErrorBody | null;
				throw new ApiError(response.status, body ?? { code: 'internal', message: 'PDF failed' });
			}
			download(`Jahresabschluss-${year}.pdf`, await response.blob(), 'application/pdf');
			toast.success(`Jahresabschluss ${year} erstellt`);
		});

	const importsList = [
		{
			kind: 'clients',
			title: 'Kunden',
			hint: 'Name, Adresse, Kontakt und MWST-Nummer.',
			example: '/examples/clients-example.csv'
		},
		{
			kind: 'items',
			title: 'Artikel',
			hint: 'Bezeichnung, Einheit, Preis in Franken und MWST-Satz.',
			example: '/examples/items-example.csv'
		},
		{
			kind: 'expenses',
			title: 'Ausgaben',
			hint: 'Datum, Lieferant, Kategorie, Betrag in Franken, auch wiederkehrende.',
			example: '/examples/expenses-example.csv'
		},
		{
			kind: 'time',
			title: 'Zeiterfassung',
			hint: 'CSV mit den Spalten Group, Task, Start Date, End Date, Duration, Notes, oder JSON aus dem Export oben. Fehlende Projekte und Aufgaben werden angelegt.',
			json: true
		}
	] as const;

	const periodHint = $derived(period ? `Zeitraum: ${period.label}.` : 'Zeitraum wählen.');

	const exportsList = $derived([
		{
			title: 'Alle Daten',
			hint: 'Eine JSON-Datei mit Firma, Kunden, Artikeln, Dokumenten, Zeiten und Ausgaben. Ohne Papierkorb, PDFs und Belege.',
			needsPeriod: false,
			blocked: false,
			options: null,
			actions: [{ key: 'all', label: 'JSON', run: exportAll }]
		},
		{
			title: 'Dokumente',
			hint: `Inklusive archivierter Vorgänge, nach Ausstellungsdatum. ${periodHint}`,
			needsPeriod: true,
			blocked: noDocumentType,
			options: 'documents',
			actions: [
				{ key: 'documents-csv', label: 'CSV', run: () => exportDocuments('csv') },
				{ key: 'documents-json', label: 'JSON', run: () => exportDocuments('json') }
			]
		},
		{
			title: 'Zeiteinträge',
			hint: `Mit Projekt, Aufgabe und Verrechnungsstatus. JSON lässt sich wieder importieren. ${periodHint}`,
			needsPeriod: true,
			blocked: false,
			options: 'time',
			actions: [
				{ key: 'time-csv', label: 'CSV', run: () => exportTime('csv') },
				{ key: 'time-json', label: 'JSON', run: () => exportTime('json') }
			]
		},
		{
			title: 'Ausgaben',
			hint: `Ohne wiederkehrende Vorlagen. ${periodHint}`,
			needsPeriod: true,
			blocked: false,
			options: null,
			actions: [{ key: 'expenses', label: 'CSV', run: exportExpenses }]
		},
		{
			title: 'Kunden',
			hint: 'Adresse, Kontakt, MWST-Nummer und Tags.',
			needsPeriod: false,
			blocked: false,
			options: null,
			actions: [{ key: 'clients', label: 'CSV', run: exportClients }]
		},
		{
			title: 'Artikel',
			hint: 'Inklusive inaktiver Artikel.',
			needsPeriod: false,
			blocked: false,
			options: null,
			actions: [{ key: 'items', label: 'CSV', run: exportItems }]
		}
	]);
</script>

<svelte:head><title>Import/Export – Offertio</title></svelte:head>
<PageHeader
	title="Import/Export"
	description="Deine Daten gehören dir: Lade sie jederzeit herunter."
/>

<div class="max-w-3xl space-y-6">
	<Card.Root>
		<Card.Header>
			<Card.Title>Export</Card.Title>
			<Card.Description>CSV öffnet sich direkt in Excel oder Numbers.</Card.Description>
		</Card.Header>
		<Card.Content class="space-y-4">
			<div class="grid gap-3 sm:grid-cols-3">
				<div class="space-y-1.5">
					<Label for="exportPeriod">Zeitraum</Label>
					<NativeSelect id="exportPeriod" bind:value={periodChoice}>
						<option value={ALL}>Alle Jahre</option>
						{#each yearOptions as option (option)}
							<option value={option}>{option}</option>
						{/each}
						<option value={CUSTOM}>Eigener Zeitraum</option>
					</NativeSelect>
				</div>
				{#if periodChoice === CUSTOM}
					<div class="space-y-1.5">
						<Label for="exportFrom">Von</Label>
						<Input
							id="exportFrom"
							type="date"
							bind:value={customFrom}
							aria-invalid={rangeReversed}
						/>
					</div>
					<div class="space-y-1.5">
						<Label for="exportTo">Bis</Label>
						<Input id="exportTo" type="date" bind:value={customTo} aria-invalid={rangeReversed} />
					</div>
				{/if}
			</div>
			{#if rangeReversed}
				<p class="text-sm text-destructive-ink" role="alert">
					Das Enddatum liegt vor dem Startdatum.
				</p>
			{/if}
			<ul class="divide-y divide-border/70">
				{#each exportsList as item (item.title)}
					<li class="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
						<div class="min-w-0 flex-1 basis-48">
							<p class="font-medium">{item.title}</p>
							<p class="text-xs text-muted-foreground">{item.hint}</p>
						</div>
						<div class="ml-auto flex shrink-0 gap-2">
							{#each item.actions as action (action.key)}
								<Button
									variant="outline"
									size="sm"
									disabled={(busy !== null && busy !== action.key) ||
										item.blocked ||
										(item.needsPeriod && period === null)}
									aria-label="{item.title} als {action.label} exportieren"
									onclick={action.run}
								>
									{#if busy === action.key}
										<LoaderCircle class="animate-spin" aria-hidden="true" />
									{:else}
										<Download aria-hidden="true" />
									{/if}
									{action.label}
								</Button>
							{/each}
						</div>
						{#if item.options === 'documents'}
							<div class="flex basis-full flex-wrap gap-x-4 gap-y-2">
								{#each DOCUMENT_TYPE_OPTIONS as option (option.value)}
									<Label class="font-normal">
										<Checkbox bind:checked={documentTypes[option.value]} />
										{option.label}
									</Label>
								{/each}
								<Label class="font-normal">
									<Checkbox bind:checked={withLines} />
									Mit Positionen
								</Label>
							</div>
							{#if noDocumentType}
								<p class="basis-full text-sm text-destructive-ink" role="alert">
									Wähle mindestens eine Dokumentart.
								</p>
							{/if}
						{:else if item.options === 'time'}
							<div class="flex basis-full flex-wrap items-center gap-x-4 gap-y-2">
								<NativeSelect
									size="sm"
									class="w-full sm:w-56"
									aria-label="Projekt der Zeiteinträge"
									bind:value={timeProject}
								>
									<option value={ALL_PROJECTS}>Alle Projekte</option>
									{#each data.projects as project (project.id)}
										<option value={project.id}>{project.name}</option>
									{/each}
								</NativeSelect>
								<Label class="font-normal">
									<Checkbox bind:checked={billableOnly} />
									Nur verrechenbare
								</Label>
							</div>
						{/if}
					</li>
				{/each}
				<li class="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
					<div class="min-w-0 flex-1 basis-48">
						<p class="font-medium">Jahresabschluss</p>
						<p class="text-xs text-muted-foreground">
							Erfolgsrechnung, MWST, Umsatz, Ausgaben und Zeit als PDF.
						</p>
					</div>
					<div class="ml-auto flex shrink-0 items-center gap-2">
						<NativeSelect
							size="sm"
							class="w-24"
							aria-label="Jahr des Jahresabschlusses"
							bind:value={statementYear}
						>
							{#each yearOptions as option (option)}
								<option value={option}>{option}</option>
							{/each}
						</NativeSelect>
						<Button
							variant="outline"
							size="sm"
							disabled={busy !== null && busy !== 'statement'}
							aria-label="Jahresabschluss als PDF herunterladen"
							onclick={exportStatement}
						>
							{#if busy === 'statement'}
								<LoaderCircle class="animate-spin" aria-hidden="true" />
							{:else}
								<Download aria-hidden="true" />
							{/if}
							PDF
						</Button>
					</div>
				</li>
			</ul>
		</Card.Content>
	</Card.Root>
	<Card.Root>
		<Card.Header>
			<Card.Title>Import</Card.Title>
			<Card.Description>
				Aus CSV-Dateien, Trennzeichen Komma oder Semikolon, Spaltennamen wie in der Beispieldatei;
				Zeiterfassung auch als JSON. Du siehst zuerst, was importiert würde; vorhandene Einträge
				werden übersprungen.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<ul class="divide-y divide-border/70">
				{#each importsList as item (item.kind)}
					<ImportRow
						{...item}
						locked={importRunning}
						onrunning={(running) => (importRunning = running)}
					/>
				{/each}
			</ul>
		</Card.Content>
	</Card.Root>
</div>
