<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import { api, ApiError } from '$lib/api/client';
	import type { TimeEntry } from '$lib/api/types';
	import {
		chf,
		date,
		dateTime,
		displayStatus,
		documentLabel,
		hours,
		todayZurich,
		STATUS_LABELS,
		STATUS_VARIANT
	} from '$lib/format';
	import { clientKpis, inactivity } from '$lib/clients/kpis';
	import { tagVariant } from '$lib/clients/tags';
	import { projectStats } from '$lib/time/project-stats';
	import TagsDialog from '$lib/components/clients/TagsDialog.svelte';
	import ProjectDialog from '$lib/components/time/ProjectDialog.svelte';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import StatCard from '$lib/components/layout/StatCard.svelte';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { ArrowLeft, Pencil, Plus } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Card from '$lib/components/ui/card';
	import * as Dialog from '$lib/components/ui/dialog';

	let { data } = $props();
	let contactOpen = $state(false);
	let contactFirst = $state('');
	let contactLast = $state('');
	let contactEmail = $state('');
	let contactRole = $state('');
	let contactPhone = $state('');
	let contactError = $state<string | null>(null);
	let busy = $state(false);
	let noteType = $state<'note' | 'call' | 'meeting'>('note');
	let noteContent = $state('');
	let savingNote = $state(false);
	let savingFollowUp = $state(false);
	let followUpDue = $state('');
	let followUpText = $state('');
	let tagsOpen = $state(false);
	let projectOpen = $state(false);

	const ACTIVITY_LABELS: Record<string, string> = {
		system: 'System',
		note: 'Notiz',
		call: 'Anruf',
		meeting: 'Termin'
	};

	async function addNote(event: SubmitEvent) {
		event.preventDefault();
		if (!noteContent.trim() || savingNote) return;
		savingNote = true;
		try {
			await api.post(`/clients/${data.client.id}/activities`, {
				type: noteType,
				content: noteContent.trim()
			});
			noteContent = '';
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen');
		} finally {
			savingNote = false;
		}
	}

	async function addFollowUp(event: SubmitEvent) {
		event.preventDefault();
		if (!followUpDue || !followUpText.trim() || savingFollowUp) return;
		savingFollowUp = true;
		try {
			await api.post(`/clients/${data.client.id}/follow-ups`, {
				dueOn: followUpDue,
				description: followUpText.trim()
			});
			followUpDue = '';
			followUpText = '';
			toast.success('Wiedervorlage angelegt');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen');
		} finally {
			savingFollowUp = false;
		}
	}

	async function closeFollowUp(id: string, status: 'done' | 'skipped' | 'pending') {
		try {
			await api.patch(`/follow-ups/${id}`, { status });
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen');
		}
	}

	const openFollowUps = $derived(data.followUps.filter((f) => f.status === 'pending'));
	const closedFollowUps = $derived(data.followUps.filter((f) => f.status !== 'pending'));

	async function addContact(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		contactError = null;
		try {
			await api.post(`/clients/${data.client.id}/contacts`, {
				firstName: contactFirst.trim(),
				lastName: contactLast.trim(),
				email: contactEmail.trim() || null,
				phone: contactPhone.trim() || null,
				role: contactRole.trim() || null
			});
			contactOpen = false;
			contactFirst = contactLast = contactEmail = contactPhone = contactRole = '';
			toast.success('Kontaktperson hinzugefügt');
			await invalidateAll();
		} catch (e) {
			contactError = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}

	async function setPrimary(id: string) {
		try {
			await api.patch(`/contacts/${id}`, { isPrimary: true });
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen');
		}
	}

	async function removeContact(id: string) {
		const ok = await confirmDialog({
			title: 'Kontaktperson entfernen?',
			description: 'Dieser Schritt lässt sich nicht rückgängig machen.',
			confirmLabel: 'Entfernen',
			destructive: true
		});
		if (!ok) return;
		try {
			await api.delete(`/contacts/${id}`);
			toast.success('Kontaktperson entfernt');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Entfernen fehlgeschlagen');
		}
	}

	async function trashClient() {
		const ok = await confirmDialog({
			title: `${data.client.name} in den Papierkorb verschieben?`,
			description: `${
				data.pipelines.length === 0
					? ''
					: data.pipelines.length === 1
						? '1 Vorgang bleibt erhalten und lesbar. '
						: `${data.pipelines.length} Vorgänge bleiben erhalten und lesbar. `
			}Du kannst den Kunden im Papierkorb wiederherstellen.`,
			confirmLabel: 'Verschieben',
			destructive: true
		});
		if (!ok) return;
		try {
			await api.delete(`/clients/${data.client.id}`);
			toast.success('Kunde in den Papierkorb verschoben');
			await goto('/kunden');
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Löschen fehlgeschlagen');
		}
	}

	async function restoreClient() {
		try {
			await api.post(`/trash/client/${data.client.id}/restore`, {});
			toast.success('Kunde wiederhergestellt');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Wiederherstellen fehlgeschlagen');
		}
	}

	const documents = $derived(data.pipelines.flatMap((p) => p.documents));
	const today = todayZurich();
	const offers = $derived(documents.filter((d) => d.type === 'offer'));
	const openOffers = $derived(offers.filter((d) => displayStatus(d, today) === 'sent').length);
	const invoices = $derived(documents.filter((d) => d.type === 'invoice'));
	const paidBy = $derived.by(() => {
		const map = new Map<string, number>();
		for (const p of data.payments) map.set(p.documentId, (map.get(p.documentId) ?? 0) + p.amount);
		return map;
	});
	const unpaid = $derived(
		invoices.filter((d) => d.status === 'sent' || d.status === 'partially_paid')
	);
	const unpaidTotal = $derived(unpaid.reduce((s, d) => s + d.total - (paidBy.get(d.id) ?? 0), 0));
	const hasOverdue = $derived(unpaid.some((d) => displayStatus(d, today) === 'overdue'));
	const kpi = $derived(clientKpis(data.pipelines, data.payments).get(data.client.id));
	const revenue = $derived(kpi?.revenue ?? 0);
	// Migrated clients have no activity rows: their documents still count as contact.
	const lastContact = $derived(
		[data.activities[0]?.occurredAt, kpi?.lastActivity]
			.filter((v) => !!v)
			.sort()
			.at(-1) ?? null
	);
	const contactState = $derived(inactivity(lastContact));
	const zurichDay = (iso: string) =>
		new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date(iso));

	const docOrder = { offer: 0, invoice: 1, delivery_note: 2, credit_note: 3 } as const;
	const sortedDocs = <T extends { type: keyof typeof docOrder; createdAt: string }>(docs: T[]) =>
		[...docs].sort(
			(a, b) => docOrder[a.type] - docOrder[b.type] || a.createdAt.localeCompare(b.createdAt)
		);
	const sortedProjects = $derived(
		[...data.projects].sort((a, b) => Number(b.isActive) - Number(a.isActive))
	);
	const entriesByProject = $derived.by(() => {
		const map = new Map<string, TimeEntry[]>();
		for (const entry of data.timeEntries)
			map.set(entry.projectId, [...(map.get(entry.projectId) ?? []), entry]);
		return map;
	});
	// The schema does not restrict the scheme, so a stored javascript: URL must not become a link.
	const websiteHref = (w: string) => (/^https?:\/\//i.test(w) ? w : `https://${w}`);

	const addressLines = $derived(
		[data.client.street, `${data.client.postalCode} ${data.client.city}`].filter(Boolean)
	);
</script>

<svelte:head><title>{data.client.name} – Offertio</title></svelte:head>

<PageHeader
	title={data.client.name}
	description={data.client.type === 'company' ? 'Firma' : 'Privatperson'}
>
	{#snippet meta()}
		<a
			class="inline-flex items-center gap-1 hover:text-foreground hover:underline focus-visible:underline"
			href="/kunden"
		>
			<ArrowLeft class="size-3.5" aria-hidden="true" /> Alle Kunden
		</a>
		{#each data.client.tags as tag (tag)}<Badge variant={tagVariant(tag)}>{tag}</Badge>{/each}
		{#if !data.client.deletedAt}
			<Button
				size="xs"
				variant="ghost"
				class="text-muted-foreground"
				onclick={() => (tagsOpen = true)}
			>
				<Pencil class="size-3" aria-hidden="true" />
				{data.client.tags.length > 0 ? 'Tags' : 'Tags hinzufügen'}
			</Button>
		{/if}
	{/snippet}
	{#snippet actions()}
		{#if data.client.deletedAt}
			<Button onclick={restoreClient}>Wiederherstellen</Button>
		{:else}
			<Button
				variant="ghost"
				class="text-destructive hover:text-destructive max-sm:order-last"
				onclick={trashClient}>Löschen</Button
			>
			<Button variant="outline" href="/kunden/{data.client.id}/bearbeiten">Bearbeiten</Button>
			<Button href="/dokumente/neu?kunde={data.client.id}">
				<Plus class="size-4" aria-hidden="true" /> Neues Dokument
			</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if data.client.deletedAt}
	<p class="mb-6 rounded-2xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">
		Dieser Kunde liegt seit {dateTime(data.client.deletedAt)} im Papierkorb. Vorgänge und Dokumente bleiben
		lesbar.
	</p>
{/if}

<div class="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
	<StatCard
		label="Offerten"
		value={String(offers.length)}
		hint={openOffers > 0 ? `${openOffers} offen` : undefined}
	/>
	<StatCard label="Rechnungen" value={String(invoices.length)}>
		{#snippet hint()}
			{#if unpaid.length > 0}
				<span class={hasOverdue ? 'font-medium text-destructive-ink' : ''}
					><span class="whitespace-nowrap">{chf(unpaidTotal)}</span> offen</span
				>
			{/if}
		{/snippet}
	</StatCard>
	<StatCard label="Umsatz" value={chf(revenue)} hint="bezahlte Rechnungen" />
	<StatCard
		label="Letzter Kontakt"
		value={lastContact ? date(zurichDay(lastContact)) : 'Noch keiner'}
	>
		{#snippet hint()}
			{#if lastContact && contactState === 'warning'}
				<span class="text-warning-ink">Lange her</span>
			{:else if lastContact && contactState === 'error'}
				<span class="text-destructive-ink">Inaktiv</span>
			{/if}
		{/snippet}
	</StatCard>
</div>

<div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
	<div class="max-lg:contents lg:col-span-2 lg:space-y-6">
		<Card.Root class="max-lg:order-2">
			<Card.Header><Card.Title>Vorgänge</Card.Title></Card.Header>
			<Card.Content>
				{#if data.pipelines.length === 0}
					<p class="text-sm text-muted-foreground">Noch keine Dokumente für diesen Kunden.</p>
					{#if !data.client.deletedAt}
						<Button
							class="mt-3"
							variant="outline"
							size="sm"
							href="/dokumente/neu?kunde={data.client.id}">Neues Dokument</Button
						>
					{/if}
				{:else}
					<ul class="divide-y divide-border">
						{#each data.pipelines as { pipeline, documents: pipelineDocs } (pipeline.id)}
							<li class="py-3 first:pt-0 last:pb-0 {pipeline.archivedAt ? 'opacity-60' : ''}">
								<div class="flex items-center gap-2">
									<a
										href="/dokumente/{pipeline.id}"
										class="truncate font-medium hover:underline focus-visible:underline"
										>{pipeline.title}</a
									>
									{#if pipeline.archivedAt}<Badge variant="outline">Archiviert</Badge>{/if}
								</div>
								{#each sortedDocs(pipelineDocs) as doc (doc.id)}
									{@const status = displayStatus(doc, today)}
									<div class="flex items-start justify-between gap-3 py-1 text-sm">
										<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
											<span>{documentLabel(doc)}</span>
											<Badge variant={STATUS_VARIANT[status] ?? 'outline'}
												>{STATUS_LABELS[status] ?? status}</Badge
											>
										</div>
										<div class="shrink-0 text-right tabular-nums">
											{#if doc.type !== 'delivery_note'}{chf(doc.total)}{/if}
											<span class="block text-xs text-muted-foreground">{date(doc.issueDate)}</span>
										</div>
									</div>
								{/each}
							</li>
						{/each}
					</ul>
				{/if}
			</Card.Content>
		</Card.Root>

		<Card.Root class="max-lg:order-4">
			<Card.Header><Card.Title>Verlauf</Card.Title></Card.Header>
			<Card.Content class="space-y-4">
				{#if !data.client.deletedAt}
					<form
						class="grid grid-cols-[7rem_minmax(0,1fr)] gap-2 sm:grid-cols-[7rem_minmax(0,1fr)_auto]"
						onsubmit={addNote}
					>
						<NativeSelect aria-label="Art des Eintrags" bind:value={noteType}>
							<option value="note">Notiz</option>
							<option value="call">Anruf</option>
							<option value="meeting">Termin</option>
						</NativeSelect>
						<Input
							placeholder="Was ist passiert?"
							aria-label="Eintrag"
							bind:value={noteContent}
							maxlength={10000}
						/>
						<Button
							type="submit"
							variant="outline"
							class="col-span-2 justify-self-end sm:col-span-1"
							disabled={!noteContent.trim() || savingNote}>Eintragen</Button
						>
					</form>
				{/if}
				{#if data.activities.length === 0}
					<p class="text-sm text-muted-foreground">Noch keine Einträge.</p>
				{:else}
					<ul class="space-y-2 text-sm">
						{#each data.activities as activity (activity.id)}
							<li class="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
								<span
									class="text-xs text-muted-foreground tabular-nums sm:w-32 sm:shrink-0 sm:text-sm"
									>{dateTime(activity.occurredAt)}</span
								>
								<span class="min-w-0 break-words whitespace-pre-line">
									{#if activity.type !== 'system'}<Badge variant="outline" class="mr-1"
											>{ACTIVITY_LABELS[activity.type]}</Badge
										>{/if}{activity.content}
								</span>
							</li>
						{/each}
					</ul>
				{/if}
			</Card.Content>
		</Card.Root>
	</div>

	<div class="max-lg:contents lg:space-y-6">
		<Card.Root class="max-lg:order-1">
			<Card.Header><Card.Title>Kontaktdaten</Card.Title></Card.Header>
			<Card.Content class="space-y-1 text-sm">
				{#each addressLines as line (line)}<p>{line}</p>{/each}
				{#if data.client.email}<p>
						<a
							class="break-words hover:underline focus-visible:underline"
							href="mailto:{data.client.email}">{data.client.email}</a
						>
					</p>{/if}
				{#if data.client.phone}<p>
						<a
							class="hover:underline focus-visible:underline"
							href="tel:{data.client.phone.replace(/\s/g, '')}">{data.client.phone}</a
						>
					</p>{/if}
				{#if data.client.website}<p>
						<a
							class="break-words hover:underline focus-visible:underline"
							href={websiteHref(data.client.website)}
							target="_blank"
							rel="noopener noreferrer">{data.client.website}</a
						>
					</p>{/if}
				{#if data.client.vatNumber}<p class="text-muted-foreground">
						MWST-Nr. {data.client.vatNumber}
					</p>{/if}
				{#if data.client.notes}<p class="pt-2 whitespace-pre-line">{data.client.notes}</p>{/if}
				{#if data.client.defaultHourlyRate !== null || data.client.defaultPaymentTermsDays !== null || data.client.defaultDiscountPct !== null}
					<h3 class="pt-3 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
						Standards
					</h3>
					{#if data.client.defaultHourlyRate !== null}<p class="tabular-nums">
							{chf(data.client.defaultHourlyRate)}/h
						</p>{/if}
					{#if data.client.defaultPaymentTermsDays !== null}<p class="tabular-nums">
							{data.client.defaultPaymentTermsDays} Tage Zahlungsfrist
						</p>{/if}
					{#if data.client.defaultDiscountPct !== null}<p class="tabular-nums">
							{data.client.defaultDiscountPct} %{data.client.defaultDiscountName
								? ` ${data.client.defaultDiscountName}`
								: ' Rabatt'}
						</p>{/if}
				{/if}
				<p class="pt-2 text-xs text-muted-foreground">Erfasst am {date(data.client.createdAt)}</p>
			</Card.Content>
		</Card.Root>

		<Card.Root class="max-lg:order-3">
			<Card.Header><Card.Title>Wiedervorlagen</Card.Title></Card.Header>
			<Card.Content class="space-y-3 text-sm">
				{#if openFollowUps.length === 0}
					<p class="text-muted-foreground">Nichts offen.</p>
				{:else}
					<ul class="space-y-2">
						{#each openFollowUps as f (f.id)}
							<li class="flex items-start gap-2">
								{#if !data.client.deletedAt}
									<Checkbox
										class="mt-0.5"
										aria-label="Erledigt: {f.description}"
										onCheckedChange={(checked) => {
											if (checked) void closeFollowUp(f.id, 'done');
										}}
									/>
								{/if}
								<span class="min-w-0 flex-1 break-words">
									<span
										class="tabular-nums {f.dueOn < todayZurich()
											? 'font-medium text-destructive-ink'
											: ''}">{date(f.dueOn)}</span
									>
									· {f.description}
								</span>
								{#if !data.client.deletedAt}
									<Button
										size="xs"
										variant="ghost"
										aria-label="{f.description} überspringen"
										onclick={() => closeFollowUp(f.id, 'skipped')}>Überspringen</Button
									>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
				{#if !data.client.deletedAt}
					<form class="grid gap-2" onsubmit={addFollowUp}>
						<Input type="date" aria-label="Fällig am" bind:value={followUpDue} required />
						<div class="flex gap-2">
							<Input
								class="flex-1"
								placeholder="Worum geht es?"
								aria-label="Beschreibung"
								bind:value={followUpText}
								maxlength={2000}
								required
							/>
							<Button
								type="submit"
								variant="outline"
								disabled={!followUpDue || !followUpText.trim() || savingFollowUp}>Anlegen</Button
							>
						</div>
					</form>
				{/if}
				{#if closedFollowUps.length > 0}
					<details class="text-xs text-muted-foreground">
						<summary>{closedFollowUps.length} erledigt oder übersprungen</summary>
						<ul class="mt-1 space-y-1">
							{#each closedFollowUps as f (f.id)}
								<li class="flex items-center justify-between gap-2">
									<span class="min-w-0 break-words">
										{date(f.dueOn)} · {f.description} ({f.status === 'done'
											? 'erledigt'
											: 'übersprungen'})
									</span>
									{#if !data.client.deletedAt}
										<Button
											size="xs"
											variant="ghost"
											aria-label="{f.description} wieder öffnen"
											onclick={() => closeFollowUp(f.id, 'pending')}>Wieder öffnen</Button
										>
									{/if}
								</li>
							{/each}
						</ul>
					</details>
				{/if}
			</Card.Content>
		</Card.Root>

		<Card.Root class="max-lg:order-5">
			<Card.Header>
				<Card.Title>Kontaktpersonen</Card.Title>
				{#if !data.client.deletedAt}
					<Card.Action class="-my-1 -mr-3">
						<Dialog.Root bind:open={contactOpen} onOpenChange={() => (contactError = null)}>
							<Dialog.Trigger>
								{#snippet child({ props })}
									<Button size="sm" variant="ghost" {...props}
										><Plus class="size-3.5" aria-hidden="true" /> Hinzufügen</Button
									>
								{/snippet}
							</Dialog.Trigger>
							<Dialog.Content class="sm:max-w-md">
								<Dialog.Header>
									<Dialog.Title>Kontaktperson hinzufügen</Dialog.Title>
								</Dialog.Header>
								<form class="grid gap-4 sm:grid-cols-2" onsubmit={addContact}>
									<div class="space-y-1.5">
										<Label for="cFirst">Vorname</Label><Input
											id="cFirst"
											bind:value={contactFirst}
											required
										/>
									</div>
									<div class="space-y-1.5">
										<Label for="cLast">Nachname</Label><Input
											id="cLast"
											bind:value={contactLast}
											required
										/>
									</div>
									<div class="space-y-1.5">
										<Label for="cEmail">E-Mail</Label><Input
											id="cEmail"
											type="email"
											bind:value={contactEmail}
										/>
									</div>
									<div class="space-y-1.5">
										<Label for="cPhone">Telefon</Label><Input
											id="cPhone"
											type="tel"
											bind:value={contactPhone}
										/>
									</div>
									<div class="space-y-1.5 sm:col-span-2">
										<Label for="cRole">Funktion</Label><Input id="cRole" bind:value={contactRole} />
									</div>
									{#if contactError}<p
											class="text-sm text-destructive-ink sm:col-span-2"
											role="alert"
										>
											{contactError}
										</p>{/if}
									<Dialog.Footer class="sm:col-span-2">
										<Button type="button" variant="ghost" onclick={() => (contactOpen = false)}
											>Abbrechen</Button
										>
										<Button type="submit" disabled={busy}>Speichern</Button>
									</Dialog.Footer>
								</form>
							</Dialog.Content>
						</Dialog.Root>
					</Card.Action>
				{/if}
			</Card.Header>
			<Card.Content>
				{#if data.contacts.length === 0}
					<p class="text-sm text-muted-foreground">Keine Kontaktpersonen.</p>
				{:else}
					<ul class="space-y-3 text-sm">
						{#each data.contacts as contact (contact.id)}
							<li>
								<div class="flex flex-wrap items-center gap-2">
									<span class="font-medium">{contact.firstName} {contact.lastName}</span>
									{#if contact.isPrimary}<Badge variant="secondary">Hauptkontakt</Badge>{/if}
								</div>
								{#if contact.role}<p class="text-muted-foreground">{contact.role}</p>{/if}
								{#if contact.email}<p>
										<a
											class="break-words hover:underline focus-visible:underline"
											href="mailto:{contact.email}">{contact.email}</a
										>
									</p>{/if}
								{#if contact.phone}<p>
										<a
											class="hover:underline focus-visible:underline"
											href="tel:{contact.phone.replace(/\s/g, '')}">{contact.phone}</a
										>
									</p>{/if}
								{#if !data.client.deletedAt}
									<div class="mt-1 -ml-2.5 flex gap-1">
										{#if !contact.isPrimary}<Button
												size="xs"
												variant="ghost"
												aria-label="{contact.firstName} {contact.lastName} als Hauptkontakt"
												onclick={() => setPrimary(contact.id)}>Als Hauptkontakt</Button
											>{/if}
										<Button
											size="xs"
											variant="ghost"
											class="text-destructive hover:text-destructive"
											aria-label="{contact.firstName} {contact.lastName} entfernen"
											onclick={() => removeContact(contact.id)}>Entfernen</Button
										>
									</div>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</Card.Content>
		</Card.Root>

		<Card.Root class="max-lg:order-6">
			<Card.Header>
				<Card.Title>Projekte</Card.Title>
				<Card.Action class="-my-1 -mr-3 flex gap-1">
					{#if !data.client.deletedAt}
						<Button size="sm" variant="ghost" onclick={() => (projectOpen = true)}>
							<Plus class="size-3.5" aria-hidden="true" /> Projekt anlegen
						</Button>
					{/if}
					<Button size="sm" variant="ghost" href="/zeit/projekte" aria-label="Alle Projekte"
						>Alle</Button
					>
				</Card.Action>
			</Card.Header>
			<Card.Content>
				{#if sortedProjects.length === 0}
					<p class="text-sm text-muted-foreground">Keine Projekte.</p>
				{:else}
					<ul class="-mx-2 space-y-1 text-sm">
						{#each sortedProjects as project (project.id)}
							{@const stats = projectStats(project, [], entriesByProject.get(project.id) ?? [])}
							<li class={project.isActive ? '' : 'opacity-60'}>
								<a
									href="/zeit/projekte/{project.id}"
									class="block rounded-lg px-2 py-1.5 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
								>
									<span class="flex items-center justify-between gap-3">
										<span class="flex min-w-0 items-center gap-2">
											<span class="truncate font-medium">{project.name}</span>
											{#if !project.isActive}<Badge variant="outline">Inaktiv</Badge>{/if}
										</span>
										<span class="shrink-0 tabular-nums">{chf(project.hourlyRate)}/h</span>
									</span>
									<span
										class="mt-0.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground tabular-nums"
									>
										<span>{hours(stats.totalMinutes)} · {chf(stats.value)}</span>
										{#if stats.budgetPercent !== null}
											<span
												class={stats.budgetPercent >= 100
													? 'text-destructive-ink'
													: stats.budgetPercent >= 80
														? 'text-warning-ink'
														: ''}>{stats.budgetPercent} % vom Budget</span
											>
										{/if}
									</span>
									{#if stats.budgetPercent !== null}
										<span
											class="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted"
											aria-hidden="true"
										>
											<span
												class="block h-full rounded-full {stats.budgetPercent >= 100
													? 'bg-destructive'
													: stats.budgetPercent >= 80
														? 'bg-warning'
														: 'bg-primary'}"
												style="width: {Math.min(stats.budgetPercent, 100)}%"
											></span>
										</span>
									{/if}
								</a>
							</li>
						{/each}
					</ul>
				{/if}
			</Card.Content>
		</Card.Root>
	</div>
</div>

<TagsDialog bind:open={tagsOpen} client={data.client} />
<ProjectDialog bind:open={projectOpen} clients={[data.client]} defaultClientId={data.client.id} />
