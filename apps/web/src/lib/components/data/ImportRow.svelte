<script lang="ts">
	import { onDestroy } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { api, ApiError } from '$lib/api/client';
	import type { ImportPreview } from '$lib/api/types';
	import {
		IMPORT_BURST,
		MAX_IMPORT_FILE_BYTES,
		createPacer,
		decodeCsvBytes,
		estimateImportSeconds,
		importRequestCount,
		runImport,
		type ImportReport
	} from '$lib/data/import-run';
	import { Button } from '$lib/components/ui/button';
	import { FileUp, LoaderCircle } from '@lucide/svelte';

	let {
		kind,
		projectId,
		title,
		hint,
		example,
		json = false,
		locked,
		onrunning
	}: {
		kind: ImportPreview['kind'];
		/** Time rows only: everything goes into this project. */
		projectId?: string;
		title: string;
		hint: string;
		/** Also takes a JSON file, like the time tracking files of the old app. */
		json?: boolean;
		/** Sample file with the expected columns, where the old app had one. */
		example?: string;
		/** Another import is running; only one at a time. */
		locked: boolean;
		onrunning: (running: boolean) => void;
	} = $props();

	type Step = 'idle' | 'checking' | 'preview' | 'running' | 'done';
	let step = $state<Step>('idle');
	let input = $state<HTMLInputElement | null>(null);
	let problem = $state<string | null>(null);
	let preview = $state<ImportPreview | null>(null);
	let report = $state<ImportReport | null>(null);
	let progress = $state({ done: 0, total: 0 });
	let stop = false;

	const MAX_LISTED = 200;
	const SAMPLE_SIZE = 5;

	const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	const byStatus = (status: 'ok' | 'duplicate' | 'error') =>
		preview?.rows.filter((r) => r.status === status) ?? [];
	const readyRows = $derived(byStatus('ok'));
	const duplicates = $derived(byStatus('duplicate'));
	const errorRows = $derived(byStatus('error'));
	const requests = $derived(preview ? importRequestCount(preview) : 0);
	const seconds = $derived(estimateImportSeconds(requests));

	function duration(total: number): string {
		if (total < 90) return `etwa ${Math.max(1, Math.ceil(total))} Sekunden`;
		const minutes = Math.ceil(total / 60);
		if (minutes < 90) return `etwa ${minutes} Minuten`;
		const hours = Math.floor(minutes / 60);
		return `etwa ${hours} Std. ${minutes % 60} Min.`;
	}

	function reset() {
		step = 'idle';
		problem = null;
		preview = null;
		report = null;
		progress = { done: 0, total: 0 };
	}

	async function chosen(event: Event) {
		const element = event.currentTarget as HTMLInputElement;
		const file = element.files?.[0];
		element.value = '';
		if (!file) return;
		reset();
		const name = file.name.toLowerCase();
		if (!name.endsWith('.csv') && !(json && name.endsWith('.json'))) {
			problem = json ? 'Bitte wähle eine CSV- oder JSON-Datei.' : 'Bitte wähle eine CSV-Datei.';
			return;
		}
		if (file.size > MAX_IMPORT_FILE_BYTES) {
			problem = 'Die Datei ist zu gross (max. 1 MB).';
			return;
		}
		step = 'checking';
		try {
			const result = await api.post<ImportPreview>('/imports/preview', {
				kind,
				...(projectId ? { projectId } : {}),
				csv: decodeCsvBytes(await file.arrayBuffer())
			});
			if (result.fileError !== null) {
				problem = result.fileError;
				step = 'idle';
				return;
			}
			preview = result;
			step = 'preview';
		} catch (e) {
			problem = e instanceof ApiError ? e.userMessage : 'Die Datei konnte nicht geprüft werden.';
			step = 'idle';
		}
	}

	async function start() {
		if (!preview) return;
		stop = false;
		step = 'running';
		onrunning(true);
		progress = { done: 0, total: readyRows.length };
		try {
			report = await runImport(preview, {
				post: (path, body) => api.post(path, body),
				pacer: createPacer({}),
				cancelled: () => stop,
				onProgress: (done, total) => {
					progress = { done, total };
				}
			});
			step = 'done';
			await invalidateAll();
		} finally {
			onrunning(false);
		}
	}

	// Leaving the page ends the run; a new import of the file skips what already arrived.
	onDestroy(() => {
		stop = true;
	});
</script>

<li class="py-3 first:pt-0 last:pb-0">
	<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
		<div class="min-w-0 flex-1 basis-48">
			<p class="font-medium">{title}</p>
			<p class="text-xs text-muted-foreground">{hint}</p>
		</div>
		<div class="ml-auto flex shrink-0 gap-2">
			{#if example}
				<Button variant="ghost" size="sm" href={example} download>Beispiel</Button>
			{/if}
			<Button
				variant="outline"
				size="sm"
				disabled={locked || step === 'running' || step === 'checking'}
				aria-label="{title}: {json ? 'Datei' : 'CSV-Datei'} wählen"
				onclick={() => input?.click()}
			>
				{#if step === 'checking'}
					<LoaderCircle class="animate-spin" aria-hidden="true" />
				{:else}
					<FileUp aria-hidden="true" />
				{/if}
				{json ? 'Datei wählen' : 'CSV wählen'}
			</Button>
		</div>
	</div>
	<input
		bind:this={input}
		type="file"
		accept={json ? '.csv,text/csv,.json,application/json' : '.csv,text/csv'}
		class="hidden"
		aria-hidden="true"
		tabindex="-1"
		onchange={chosen}
	/>

	{#if problem}
		<p class="mt-2 text-sm text-destructive-ink" role="alert">{problem}</p>
	{/if}

	{#if preview && (step === 'preview' || step === 'running')}
		<div class="mt-3 space-y-3 rounded-lg bg-muted/50 p-3 text-sm" aria-live="polite">
			<div>
				<p class="font-medium">{count(preview.rowCount, 'Zeile', 'Zeilen')} gelesen</p>
				<p class="text-xs text-muted-foreground">
					{readyRows.length} bereit
					{#if duplicates.length > 0}
						· {duplicates.length} bereits vorhanden
					{/if}
					{#if errorRows.length > 0}
						· {errorRows.length} mit Fehlern
					{/if}
				</p>
			</div>

			{#if step === 'preview'}
				{#if readyRows.length > 0}
					<ul class="space-y-0.5 text-xs text-muted-foreground">
						{#each readyRows.slice(0, SAMPLE_SIZE) as row (row.row)}
							<li class="truncate">Zeile {row.row}: {row.label}</li>
						{/each}
						{#if readyRows.length > SAMPLE_SIZE}
							<li>und {readyRows.length - SAMPLE_SIZE} weitere</li>
						{/if}
					</ul>
				{/if}

				{#if duplicates.length > 0}
					<p class="text-xs text-muted-foreground">
						Bereits vorhandene Einträge werden übersprungen und nicht geändert.
					</p>
				{/if}

				{#if errorRows.length > 0}
					<div>
						<p class="text-xs font-medium">Diese Zeilen werden nicht importiert:</p>
						<ul class="mt-1 max-h-48 space-y-1 overflow-y-auto text-xs">
							{#each errorRows.slice(0, MAX_LISTED) as row (row.row)}
								<li class="wrap-anywhere text-destructive-ink">
									Zeile {row.row}{row.label ? ` (${row.label})` : ''}:
									{row.errors.map((e) => `${e.column}: ${e.message}`).join(', ')}
								</li>
							{/each}
							{#if errorRows.length > MAX_LISTED}
								<li class="text-muted-foreground">
									und {errorRows.length - MAX_LISTED} weitere
								</li>
							{/if}
						</ul>
					</div>
				{/if}

				{#if requests > IMPORT_BURST}
					<p class="text-xs text-muted-foreground">
						Dauert {duration(seconds)}. Lass diese Seite dabei offen.
					</p>
				{/if}

				<div class="flex flex-wrap justify-end gap-2">
					<Button variant="ghost" size="sm" onclick={reset}>Verwerfen</Button>
					<Button size="sm" disabled={readyRows.length === 0 || locked} onclick={start}>
						{count(readyRows.length, 'Zeile', 'Zeilen')} importieren
					</Button>
				</div>
			{:else}
				<div>
					<p class="text-xs text-muted-foreground">
						Import läuft: {progress.done} von {progress.total}. Lass diese Seite offen.
					</p>
					<div
						class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
						role="progressbar"
						aria-label="Fortschritt des Imports"
						aria-valuemin="0"
						aria-valuemax={progress.total}
						aria-valuenow={progress.done}
					>
						<div
							class="h-full rounded-full bg-primary transition-[width]"
							style="width: {progress.total === 0 ? 0 : (progress.done / progress.total) * 100}%"
						></div>
					</div>
				</div>
				<div class="flex justify-end">
					<Button variant="ghost" size="sm" onclick={() => (stop = true)}>Anhalten</Button>
				</div>
			{/if}
		</div>
	{/if}

	{#if step === 'done' && report}
		<div class="mt-3 space-y-2 rounded-lg bg-muted/50 p-3 text-sm" aria-live="polite">
			<p class="font-medium">
				{report.created} erstellt, {report.failed.length} fehlgeschlagen, {report.skipped} übersprungen
			</p>
			{#if report.notProcessed > 0}
				<p class="text-xs text-muted-foreground">
					Angehalten: {count(report.notProcessed, 'Zeile', 'Zeilen')} nicht verarbeitet. Importiere die
					Datei nochmals, bereits Erstelltes wird übersprungen.
				</p>
			{/if}
			{#if report.failed.length > 0}
				<ul class="max-h-48 space-y-1 overflow-y-auto text-xs">
					{#each report.failed.slice(0, MAX_LISTED) as failure (failure.row)}
						<li class="wrap-anywhere text-destructive-ink">
							Zeile {failure.row}{failure.label ? ` (${failure.label})` : ''}: {failure.message}
						</li>
					{/each}
					{#if report.failed.length > MAX_LISTED}
						<li class="text-muted-foreground">und {report.failed.length - MAX_LISTED} weitere</li>
					{/if}
				</ul>
			{/if}
			<div class="flex justify-end">
				<Button variant="ghost" size="sm" onclick={reset}>Schliessen</Button>
			</div>
		</div>
	{/if}
</li>
