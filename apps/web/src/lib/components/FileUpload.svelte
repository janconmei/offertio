<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { CLIENT_HEADER, clearApiCache } from '$lib/api/client';
	import { Button } from '$lib/components/ui/button';
	import { matchesAccept } from '$lib/file-drop';

	/**
	 * Sends the chosen file as raw bytes to an /api/v1 PUT endpoint. The server
	 * decides the type from the content, so `accept` is only a convenience filter.
	 */
	let {
		path,
		label = 'Datei wählen',
		accept = 'image/png,image/jpeg,application/pdf',
		maxBytes = 10 * 1024 * 1024,
		dropzone = false,
		onuploaded
	}: {
		path: string;
		label?: string;
		accept?: string;
		maxBytes?: number;
		/** Also take a file dragged onto the button (desktop only). */
		dropzone?: boolean;
		onuploaded: () => void | Promise<void>;
	} = $props();

	let input = $state<HTMLInputElement | null>(null);
	let busy = $state(false);

	let dragging = $state(false);

	function drop(event: DragEvent) {
		event.preventDefault();
		dragging = false;
		const file = event.dataTransfer?.files?.[0];
		if (!file || busy) return;
		if (!matchesAccept(file, accept)) {
			toast.error('Dieser Dateityp wird nicht unterstützt.');
			return;
		}
		void send(file);
	}

	function upload(event: Event) {
		const file = (event.currentTarget as HTMLInputElement).files?.[0];
		if (file) void send(file);
	}

	async function send(file: File) {
		if (file.size > maxBytes) {
			toast.error(`Die Datei ist zu gross (max. ${Math.round(maxBytes / 1024 / 1024)} MB).`);
			if (input) input.value = '';
			return;
		}
		busy = true;
		try {
			const response = await fetch(`/api/v1${path}`, {
				method: 'PUT',
				headers: {
					...CLIENT_HEADER,
					'content-type': 'application/octet-stream',
					'x-file-name': encodeURIComponent(file.name)
				},
				body: await file.arrayBuffer()
			});
			if (!response.ok) {
				const body = (await response.json().catch(() => null)) as { message?: string } | null;
				throw new Error(body?.message ?? 'Upload fehlgeschlagen');
			}
			clearApiCache();
			toast.success('Hochgeladen');
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Upload fehlgeschlagen');
			busy = false;
			if (input) input.value = '';
			return;
		}
		busy = false;
		if (input) input.value = '';
		await onuploaded();
	}
</script>

<input bind:this={input} type="file" {accept} class="hidden" onchange={upload} />
{#snippet button()}
	<Button type="button" size="sm" variant="outline" disabled={busy} onclick={() => input?.click()}>
		{busy ? 'Hochladen …' : label}
	</Button>
{/snippet}

{#if dropzone}
	<div
		role="group"
		aria-label="Datei hier ablegen"
		class="flex items-center gap-2 rounded-xl border border-dashed p-1.5 transition-colors motion-reduce:transition-none {dragging
			? 'border-primary bg-primary/10'
			: 'border-transparent md:border-border'}"
		ondragover={(e) => {
			e.preventDefault();
			dragging = true;
		}}
		ondragleave={() => (dragging = false)}
		ondrop={drop}
	>
		{@render button()}
		<span class="hidden pr-2 text-xs text-muted-foreground md:inline">oder hierher ziehen</span>
	</div>
{:else}
	{@render button()}
{/if}
