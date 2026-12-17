<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { TextTemplate } from '$lib/api/types';
	import { Button } from '$lib/components/ui/button';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { RichTextEditor } from '$lib/components/ui/rich-text';
	import * as Card from '$lib/components/ui/card';

	let { templates }: { templates: TextTemplate[] } = $props();

	const DOCUMENT_KINDS = [
		{ kind: 'intro', label: 'Einleitung', hint: 'Vorbelegung für neue Dokumente.' },
		{
			kind: 'terms',
			label: 'Bedingungen',
			hint: 'Vorbelegung für neue Dokumente: Zahlungs- und Lieferbedingungen unter dem Dokument.'
		}
	];
	const REMINDER_KINDS = [
		{ kind: 'reminder_1', label: 'Zahlungserinnerung', hint: 'Text der ersten Mahnstufe.' },
		{ kind: 'reminder_2', label: '1. Mahnung', hint: 'Text der zweiten Mahnstufe.' },
		{ kind: 'reminder_3', label: '2. Mahnung', hint: 'Text der dritten Mahnstufe.' }
	];
	const EMAIL_KINDS = [
		{
			kind: 'email_document',
			label: 'E-Mail: Dokument',
			hint: 'Begleittext beim Versand von Offerten und Rechnungen.'
		},
		{
			kind: 'email_reminder',
			label: 'E-Mail: Mahnung',
			hint: 'Begleittext beim Versand einer Mahnung.'
		},
		{
			kind: 'email_receipt',
			label: 'E-Mail: Quittung',
			hint: 'Begleittext beim Versand einer Quittung.'
		}
	];
	const GROUPS = [
		{ title: 'Dokumente', items: DOCUMENT_KINDS },
		{ title: 'Mahnungen', items: REMINDER_KINDS },
		{ title: 'E-Mail', items: EMAIL_KINDS }
	];
	const KINDS = [...DOCUMENT_KINDS, ...REMINDER_KINDS, ...EMAIL_KINDS];

	const saved = $derived<Record<string, string>>(
		Object.fromEntries(
			KINDS.map((k) => [
				k.kind,
				templates.find((t) => t.kind === k.kind && t.language === 'de')?.body ?? ''
			])
		)
	);
	// Seeded once: saving one template must not reset what is typed in the others.
	let bodies = $state<Record<string, string>>(untrack(() => ({ ...saved })));
	let busy = $state<string | null>(null);

	async function save(kind: string) {
		busy = kind;
		try {
			await api.put('/text-templates', { kind, language: 'de', body: bodies[kind] ?? '' });
			toast.success('Vorlage gespeichert');
			await invalidateAll();
			bodies[kind] = saved[kind] ?? '';
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen');
		} finally {
			busy = null;
		}
	}
</script>

<p class="mb-4 text-sm text-muted-foreground">
	Platzhalter: <code class="rounded bg-muted px-1 py-0.5 font-mono text-xs"
		>{'{{client.name}}'}</code
	>,
	<code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">{'{{document.type}}'}</code>,
	<code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">{'{{document.number}}'}</code>,
	<code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">{'{{document.total}}'}</code> und
	<code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">{'{{document.due_date}}'}</code>
	werden in E-Mails und Mahnungen ersetzt. Leere Vorlagen verwenden den Standardtext.
</p>
<div class="space-y-6">
	{#each GROUPS as group (group.title)}
		<section>
			<h2 class="mb-2 text-sm font-medium">
				{group.title}
			</h2>
			<div class="grid gap-4 md:grid-cols-2">
				{#each group.items as item (item.kind)}
					<Card.Root>
						<Card.Header
							><Card.Title aria-level={3}>{item.label}</Card.Title><Card.Description
								>{item.hint}</Card.Description
							></Card.Header
						>
						<Card.Content class="grid gap-3">
							<div class="space-y-1.5">
								{#if DOCUMENT_KINDS.includes(item)}
									<RichTextEditor
										label={item.label}
										bind:value={bodies[item.kind]}
										placeholder="Standardtext verwenden"
									/>
								{:else}
									<Label for="tpl-{item.kind}" class="sr-only">{item.label}</Label>
									<Textarea
										id="tpl-{item.kind}"
										rows={5}
										bind:value={bodies[item.kind]}
										placeholder="Standardtext verwenden"
									/>
								{/if}
							</div>
							<Button
								size="sm"
								variant="outline"
								class="justify-self-start"
								disabled={busy === item.kind ||
									(bodies[item.kind] ?? '') === (saved[item.kind] ?? '')}
								onclick={() => save(item.kind)}
								>{busy === item.kind ? 'Speichern …' : 'Speichern'}</Button
							>
						</Card.Content>
					</Card.Root>
				{/each}
			</div>
		</section>
	{/each}
</div>
