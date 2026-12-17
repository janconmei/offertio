<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { api, ApiError } from '$lib/api/client';
	import type { NumberSequence, TextTemplate } from '$lib/api/types';
	import { DOCUMENT_TYPE_LABELS } from '$lib/format';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { createAutosave, type AutosaveState } from '$lib/setup/autosave';
	import { previewNumber } from '$lib/settings/organisation-fields';
	import SetupSaveStatus from './SetupSaveStatus.svelte';

	let {
		sequences,
		templates,
		suggestions,
		onsaved
	}: {
		sequences: NumberSequence[];
		templates: TextTemplate[];
		suggestions: Record<string, string>;
		onsaved: (saved: { sequences: NumberSequence[]; templates: TextTemplate[] }) => void;
	} = $props();

	const EDITABLE = ['offer', 'invoice'] as const;
	const TEXTS = [
		{
			kind: 'intro',
			label: 'Einleitung',
			hint: 'Steht über den Positionen, auf Offerten und Rechnungen.'
		},
		{
			kind: 'terms',
			label: 'Bedingungen',
			hint: 'Steht unter dem Dokument auf einer eigenen Seite.'
		},
		{
			kind: 'email_document',
			label: 'E-Mail beim Versand',
			hint: 'Der Text, wenn du ein Dokument direkt aus Offertio verschickst.'
		}
	] as const;

	const initialSequences = untrack(() => sequences);
	const initialTemplates = untrack(() => templates);
	const initialSuggestions = untrack(() => suggestions);

	let prefixes = $state<Record<string, string>>(
		Object.fromEntries(initialSequences.map((s) => [s.id, s.prefix]))
	);
	let prefixHints = $state<Record<string, string>>({});
	const bodyFor = (kind: string) =>
		initialTemplates.find((t) => t.kind === kind && t.language === 'de')?.body ??
		initialSuggestions[kind] ??
		'';
	let bodies = $state<Record<string, string>>(
		Object.fromEntries(TEXTS.map((t) => [t.kind, bodyFor(t.kind)]))
	);
	let problem = $state<string | null>(null);
	let status = $state<AutosaveState>('idle');

	const storedSequences = $state(initialSequences.map((s) => ({ ...s })));
	const storedBodies = $state<Record<string, string>>(
		Object.fromEntries(
			initialTemplates.filter((t) => t.language === 'de').map((t) => [t.kind, t.body])
		)
	);

	async function saveEverything(): Promise<boolean> {
		const nextHints: Record<string, string> = {};
		let ok = true;
		try {
			for (const sequence of storedSequences) {
				const prefix = (prefixes[sequence.id] ?? '').trim();
				if (prefix === sequence.prefix) continue;
				if (!/^[A-Za-z0-9._-]*$/.test(prefix)) {
					nextHints[sequence.id] = 'Nur Buchstaben, Ziffern und . _ - sind erlaubt.';
					ok = false;
					continue;
				}
				const updated = await api.patch<NumberSequence>(
					`/organisation/number-sequences/${sequence.id}`,
					{ prefix }
				);
				Object.assign(sequence, updated);
			}
			for (const { kind } of TEXTS) {
				const body = bodies[kind] ?? '';
				if (body === (storedBodies[kind] ?? '')) continue;
				await api.put<TextTemplate>('/text-templates', { kind, language: 'de', body });
				storedBodies[kind] = body;
			}
			problem = null;
			onsaved({
				sequences: storedSequences.map((s) => ({ ...s })),
				templates: Object.entries(storedBodies).map(
					([kind, body]) => ({ kind, language: 'de', body }) as TextTemplate
				)
			});
		} catch (e) {
			problem = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
			ok = false;
		}
		prefixHints = nextHints;
		return ok;
	}

	const autosave = createAutosave({ onstate: (s) => (status = s), save: saveEverything });

	onDestroy(() => void autosave.flush());
	export const flush = () => autosave.flush();
	/** Continuing accepts the suggestions, so they are stored even without typing. */
	export function accept() {
		autosave.schedule();
		return autosave.flush();
	}

	const placeholderHelp = [
		{ token: '{{client.name}}', meaning: 'Name des Kunden' },
		{ token: '{{document.type}}', meaning: 'Offerte, Rechnung …' },
		{ token: '{{document.number}}', meaning: 'Dokumentnummer' },
		{ token: '{{document.total}}', meaning: 'Gesamtbetrag' },
		{ token: '{{document.due_date}}', meaning: 'Zahlbar bis' }
	];
</script>

<form oninput={() => autosave.schedule()} onsubmit={(e) => e.preventDefault()} class="space-y-6">
	<Card.Root>
		<Card.Header>
			<Card.Title>Dokumentnummern</Card.Title>
			<Card.Description>
				Offertio zählt fortlaufend und ohne Lücken. Du bestimmst nur, womit die Nummer beginnt.
				Lieferscheine und Gutschriften passt du in den Einstellungen an.
			</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			{#each storedSequences.filter( (s) => (EDITABLE as readonly string[]).includes(s.documentType) ) as sequence (sequence.id)}
				<div class="space-y-1.5">
					<Label for="setupPrefix-{sequence.id}"
						>{DOCUMENT_TYPE_LABELS[sequence.documentType]}: Präfix</Label
					>
					<Input
						id="setupPrefix-{sequence.id}"
						bind:value={prefixes[sequence.id]}
						maxlength={20}
						aria-invalid={prefixHints[sequence.id] ? true : undefined}
						aria-describedby="setupPrefixHint-{sequence.id}"
					/>
					<p
						id="setupPrefixHint-{sequence.id}"
						class="text-xs {prefixHints[sequence.id]
							? 'text-destructive-ink'
							: 'text-muted-foreground'}"
					>
						{prefixHints[sequence.id] ??
							`Nächste Nummer: ${previewNumber(sequence, { prefix: prefixes[sequence.id] ?? '', pattern: sequence.pattern })}`}
					</p>
				</div>
			{/each}
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>Vorschläge für deine Texte</Card.Title>
			<Card.Description
				>Wir haben Vorschläge eingetragen. Übernimm sie oder ändere sie nach Belieben, sie gelten
				für neue Dokumente und lassen sich auf jedem Dokument anpassen.</Card.Description
			>
		</Card.Header>
		<Card.Content class="space-y-5">
			{#each TEXTS as text (text.kind)}
				<div class="space-y-1.5">
					<Label for="setupText-{text.kind}">{text.label}</Label>
					<Textarea
						id="setupText-{text.kind}"
						rows={text.kind === 'email_document' ? 6 : 3}
						bind:value={bodies[text.kind]}
						aria-describedby="setupTextHint-{text.kind}"
					/>
					<p id="setupTextHint-{text.kind}" class="text-xs text-muted-foreground">{text.hint}</p>
				</div>
			{/each}
			<details class="text-sm">
				<summary class="cursor-pointer text-xs font-medium text-muted-foreground"
					>Was bedeuten die Platzhalter in geschweiften Klammern?</summary
				>
				<dl class="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[auto_1fr]">
					{#each placeholderHelp as p (p.token)}
						<dt><code class="font-mono">{p.token}</code></dt>
						<dd class="text-muted-foreground">{p.meaning}</dd>
					{/each}
				</dl>
			</details>
		</Card.Content>
	</Card.Root>
	{#if problem}<p class="text-sm text-destructive-ink" role="alert">{problem}</p>{/if}
	<SetupSaveStatus state={status} />
</form>
