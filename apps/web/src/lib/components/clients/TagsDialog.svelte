<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Client } from '$lib/api/types';
	import { addTags, tagVariant } from '$lib/clients/tags';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Dialog from '$lib/components/ui/dialog';
	import { X } from '@lucide/svelte';

	let { open = $bindable(false), client }: { open?: boolean; client: Client } = $props();

	let tags = $state<string[]>([]);
	let input = $state('');
	let suggestions = $state<string[]>([]);
	let busy = $state(false);
	let error = $state<string | null>(null);

	// Loaded on opening, so that the page itself does not fetch every client.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			tags = [...client.tags];
			input = '';
			error = null;
		});
		api
			.get<Client[]>('/clients')
			.then((clients) => {
				suggestions = [...new Set(clients.flatMap((c) => c.tags))].sort((a, b) =>
					a.localeCompare(b, 'de')
				);
			})
			.catch(() => {
				suggestions = [];
			});
	});

	const remaining = $derived(suggestions.filter((t) => !tags.includes(t)));

	function add() {
		tags = addTags(tags, input);
		input = '';
	}
	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter' && event.key !== ',') return;
		event.preventDefault();
		add();
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		error = null;
		try {
			await api.patch(`/clients/${client.id}`, { tags: addTags(tags, input) });
			toast.success('Tags gespeichert');
			open = false;
			await invalidateAll();
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header><Dialog.Title>Tags bearbeiten</Dialog.Title></Dialog.Header>
		<form class="space-y-3" onsubmit={submit}>
			{#if tags.length > 0}
				<ul class="flex flex-wrap gap-1.5">
					{#each tags as tag (tag)}
						<li>
							<Badge variant={tagVariant(tag)} class="pr-1">
								{tag}
								<button
									type="button"
									class="ml-0.5 rounded-full p-0.5 hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
									aria-label="{tag} entfernen"
									onclick={() => (tags = tags.filter((t) => t !== tag))}
								>
									<X class="size-3" aria-hidden="true" />
								</button>
							</Badge>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-sm text-muted-foreground">Noch keine Tags.</p>
			{/if}
			<div class="space-y-1.5">
				<Label for="tagInput">Neuer Tag</Label>
				<div class="flex gap-2">
					<Input id="tagInput" bind:value={input} maxlength={50} {onkeydown} autocomplete="off" />
					<Button type="button" variant="outline" disabled={!input.trim()} onclick={add}
						>Hinzufügen</Button
					>
				</div>
			</div>
			{#if remaining.length > 0}
				<div class="flex flex-wrap gap-1">
					{#each remaining as tag (tag)}
						<Button
							type="button"
							size="xs"
							variant="ghost"
							onclick={() => (tags = addTags(tags, tag))}>+ {tag}</Button
						>
					{/each}
				</div>
			{/if}
			{#if error}<p class="text-sm text-destructive-ink" role="alert">{error}</p>{/if}
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy}>{busy ? 'Speichern …' : 'Speichern'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
