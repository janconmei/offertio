<script lang="ts">
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import * as Card from '$lib/components/ui/card';
	import { DOCS_URL } from '$lib/instance';
	import { BookOpen, ExternalLink, HelpCircle, Mail } from '@lucide/svelte';

	let { data } = $props();

	const linkCard =
		'h-full transition-colors group-hover:bg-[color-mix(in_oklch,var(--card),var(--foreground)_4%)]';
	const linkClass =
		'group block rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50';

	const faq = [
		{
			q: 'Wie erstelle ich eine Rechnung aus einer Offerte?',
			a: 'Finalisiere die Offerte und wähle auf dem Vorgang «Rechnung erstellen». Die Positionen werden als Entwurf übernommen, den du vor dem Finalisieren noch anpassen kannst.'
		},
		{
			q: 'Warum kann ich ein finalisiertes Dokument nicht mehr ändern?',
			a: 'Mit dem Finalisieren vergibt Offertio die Nummer und friert das PDF ein, so wie es der Kunde erhält. Korrekturen an Rechnungen laufen über eine Gutschrift.'
		},
		{
			q: 'Wo stelle ich IBAN und Nummernkreise ein?',
			a: 'Unter Einstellungen. Mit beiden entsteht der QR-Zahlteil mit einer Referenz, über die sich Zahlungen zuordnen lassen: Eine QR-IBAN erzeugt eine QR-Referenz, eine normale IBAN eine Creditor Reference (beginnt mit RF).'
		},
		{
			q: 'Wie verrechne ich erfasste Zeit?',
			a: 'Im Dokumenteditor über «Zeit importieren». Verrechnete Einträge sind danach gesperrt und werden wieder frei, wenn du ihre Positionen aus dem Entwurf entfernst. Solange ein Entwurf Stunden enthält, lässt er sich nicht löschen.'
		},
		{
			q: 'Wann gilt eine Rechnung als überfällig?',
			a: 'Sobald das Fälligkeitsdatum verstrichen ist und noch ein Betrag offen steht. Dann lassen sich bis zu drei Mahnstufen erstellen.'
		}
	];
</script>

<svelte:head><title>Hilfe – Offertio</title></svelte:head>
<PageHeader title="Hilfe" description="Hilfe und Ressourcen zu Offertio." />

<div class="max-w-3xl space-y-6">
	<div class="grid gap-4 sm:grid-cols-2">
		<a href={DOCS_URL} target="_blank" rel="noopener noreferrer" class={linkClass}>
			<Card.Root class={linkCard}>
				<Card.Header>
					<BookOpen class="mb-2 size-5 text-muted-foreground" aria-hidden="true" />
					<Card.Title class="flex items-center gap-2">
						Dokumentation
						<ExternalLink class="size-4 text-muted-foreground" aria-hidden="true" />
						<span class="sr-only">(öffnet in neuem Tab)</span>
					</Card.Title>
					<Card.Description>
						Ausführliche Anleitungen und Tutorials zur Nutzung von Offertio.
					</Card.Description>
				</Card.Header>
			</Card.Root>
		</a>
		{#if data.instance.supportEmail}
			<a href="mailto:{data.instance.supportEmail}" class={linkClass}>
				<Card.Root class={linkCard}>
					<Card.Header>
						<Mail class="mb-2 size-5 text-muted-foreground" aria-hidden="true" />
						<Card.Title>Support kontaktieren</Card.Title>
						<Card.Description>
							Hast du Fragen oder brauchst du Unterstützung? Schreib uns.
						</Card.Description>
					</Card.Header>
				</Card.Root>
			</a>
		{/if}
	</div>

	<Card.Root>
		<Card.Header>
			<Card.Title class="flex items-center gap-2">
				<HelpCircle class="size-4 text-muted-foreground" aria-hidden="true" />
				Häufige Fragen
			</Card.Title>
		</Card.Header>
		<Card.Content>
			<dl class="space-y-4">
				{#each faq as item (item.q)}
					<div>
						<dt class="font-medium">{item.q}</dt>
						<dd class="mt-1 leading-relaxed text-muted-foreground">{item.a}</dd>
					</div>
				{/each}
			</dl>
		</Card.Content>
	</Card.Root>

	{#if data.instance.legalLinks.length > 0}
		<p class="text-sm text-muted-foreground">
			{#each data.instance.legalLinks as link, index (link.kind)}
				{#if index > 0}<span class="mx-1.5" aria-hidden="true">·</span>{/if}
				<a
					href={link.href}
					target="_blank"
					rel="noopener"
					class="underline underline-offset-3 hover:text-foreground">{link.label}</a
				>
			{/each}
		</p>
	{/if}
</div>
