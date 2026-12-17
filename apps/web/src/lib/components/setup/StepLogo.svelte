<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Organisation } from '$lib/api/types';
	import FileUpload from '$lib/components/FileUpload.svelte';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';

	let {
		organisation,
		onchanged
	}: { organisation: Organisation; onchanged: () => void | Promise<void> } = $props();

	let logoVersion = $state(0);

	async function remove() {
		const ok = await confirmDialog({
			title: 'Logo entfernen?',
			confirmLabel: 'Entfernen',
			destructive: true
		});
		if (!ok) return;
		try {
			await api.delete('/organisation/logo');
			toast.success('Logo entfernt');
			logoVersion += 1;
			await onchanged();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Entfernen fehlgeschlagen');
		}
	}

	async function uploaded() {
		logoVersion += 1;
		await onchanged();
	}

	export const flush = async () => true;
</script>

<Card.Root>
	<Card.Header>
		<Card.Title>Dein Logo</Card.Title>
		<Card.Description
			>Erscheint oben links auf jedem Dokument. PNG oder JPEG, höchstens 2 MB. Am schönsten wirkt
			ein Logo mit transparentem Hintergrund.</Card.Description
		>
	</Card.Header>
	<Card.Content class="space-y-4">
		{#if organisation.logoFileId}
			<!-- White on purpose: it previews the logo on PDF paper, dark logos would vanish otherwise. -->
			<img
				src="/api/v1/organisation/logo?v={logoVersion}"
				alt="Dein aktuelles Logo"
				class="h-20 max-w-56 rounded-xl border border-border bg-white object-contain p-2"
			/>
		{:else}
			<p class="text-sm text-muted-foreground">
				Noch kein Logo. Du kannst es auch später ergänzen.
			</p>
		{/if}
		<div class="flex flex-wrap items-center gap-3">
			<FileUpload
				path="/organisation/logo"
				label={organisation.logoFileId ? 'Logo ersetzen' : 'Logo hochladen'}
				accept="image/png,image/jpeg"
				maxBytes={2 * 1024 * 1024}
				dropzone
				onuploaded={uploaded}
			/>
			{#if organisation.logoFileId}
				<Button
					type="button"
					size="sm"
					variant="ghost"
					class="text-destructive hover:text-destructive"
					onclick={remove}>Entfernen</Button
				>
			{/if}
		</div>
	</Card.Content>
</Card.Root>
