<script lang="ts">
	import { untrack } from 'svelte';
	import { DEFAULT_PREFS, moveSection, type SectionId } from '$lib/analytics/sections';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { ChevronDown, ChevronUp } from '@lucide/svelte';

	let {
		open = $bindable(false),
		order,
		titles,
		onsave
	}: {
		open?: boolean;
		order: SectionId[];
		titles: Record<SectionId, string>;
		onsave: (order: SectionId[]) => void;
	} = $props();

	let draft = $state<SectionId[]>([]);
	$effect(() => {
		if (open) draft = untrack(() => [...order]);
	});

	function save() {
		onsave(draft);
		open = false;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Layout bearbeiten</Dialog.Title>
			<Dialog.Description>Reihenfolge der Abschnitte. Gilt für diesen Browser.</Dialog.Description>
		</Dialog.Header>
		<ol class="space-y-1">
			{#each draft as id, i (id)}
				<li class="flex items-center gap-2 rounded-xl border border-border px-3 py-1.5 text-sm">
					<span class="min-w-0 flex-1 truncate font-medium">{titles[id]}</span>
					<Button
						size="icon-sm"
						variant="ghost"
						disabled={i === 0}
						aria-label="{titles[id]} nach oben"
						onclick={() => (draft = moveSection(draft, id, -1))}
					>
						<ChevronUp class="size-4" aria-hidden="true" />
					</Button>
					<Button
						size="icon-sm"
						variant="ghost"
						disabled={i === draft.length - 1}
						aria-label="{titles[id]} nach unten"
						onclick={() => (draft = moveSection(draft, id, 1))}
					>
						<ChevronDown class="size-4" aria-hidden="true" />
					</Button>
				</li>
			{/each}
		</ol>
		<Dialog.Footer>
			<Button variant="ghost" onclick={() => (draft = [...DEFAULT_PREFS.order])}
				>Zurücksetzen</Button
			>
			<Button variant="outline" onclick={() => (open = false)}>Abbrechen</Button>
			<Button onclick={save}>Speichern</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
