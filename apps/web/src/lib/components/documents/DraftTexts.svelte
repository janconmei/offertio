<script lang="ts">
	import type { DraftForm } from '$lib/documents/draft-form.svelte';
	import { sameRichText } from '$lib/rich-text';
	import { Button } from '$lib/components/ui/button';
	import { Label } from '$lib/components/ui/label';
	import { RichTextEditor } from '$lib/components/ui/rich-text';
	import { Check, RotateCcw } from '@lucide/svelte';

	let {
		form,
		standards = {}
	}: {
		form: DraftForm;
		/** The organisation's standard texts in the language of this document. */
		standards?: { intro?: string; terms?: string };
	} = $props();

	const fields = [
		{ key: 'intro', label: 'Einleitung' },
		{ key: 'notes', label: 'Bemerkungen' },
		{ key: 'terms', label: 'Bedingungen' }
	] as const;

	const standardOf = (key: (typeof fields)[number]['key']) =>
		key === 'notes' ? '' : (standards[key]?.trim() ?? '');

	function restore(key: 'intro' | 'notes' | 'terms') {
		form[key] = standardOf(key);
		form.markDirty();
	}
</script>

{#each fields as field (field.key)}
	{@const standard = standardOf(field.key)}
	<div class="space-y-1.5">
		<div class="flex min-h-6 flex-wrap items-center justify-between gap-x-2">
			<Label id="{field.key}-label">{field.label}</Label>
			{#if standard !== ''}
				{#if sameRichText(form[field.key], standard)}
					<span class="inline-flex items-center gap-1 text-xs text-success-ink"
						><Check class="size-3" aria-hidden="true" /> Standard</span
					>
				{:else}
					<Button size="xs" variant="ghost" onclick={() => restore(field.key)}
						><RotateCcw aria-hidden="true" /> Auf Standard zurücksetzen</Button
					>
				{/if}
			{/if}
		</div>
		<RichTextEditor
			labelledby="{field.key}-label"
			bind:value={form[field.key]}
			oninput={form.markDirty}
		/>
	</div>
{/each}
