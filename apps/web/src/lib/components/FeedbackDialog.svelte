<script lang="ts">
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { ImagePlus, X } from '@lucide/svelte';
	import { api, ApiError } from '$lib/api/client';
	import { feedbackDialog } from '$lib/feedback/state.svelte';
	import { MAX_IMAGES, shrinkImage, toBase64 } from '$lib/feedback/images';
	import { Button } from '$lib/components/ui/button';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as Dialog from '$lib/components/ui/dialog';

	type Picked = { blob: Blob; url: string };

	let kind = $state<'problem' | 'idea' | 'question'>('problem');
	let message = $state('');
	let images = $state<Picked[]>([]);
	let busy = $state(false);
	let reading = $state(false);
	let error = $state<string | null>(null);

	function reset() {
		for (const image of images) URL.revokeObjectURL(image.url);
		images = [];
		message = '';
		kind = 'problem';
		error = null;
	}

	async function pick(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = [...(input.files ?? [])].slice(0, MAX_IMAGES - images.length);
		input.value = '';
		reading = true;
		error = null;
		for (const file of files) {
			const blob = await shrinkImage(file);
			if (blob) images.push({ blob, url: URL.createObjectURL(blob) });
			else error = `«${file.name}» konnte nicht gelesen werden. Bitte PNG oder JPEG verwenden.`;
		}
		reading = false;
	}

	function remove(index: number) {
		const [gone] = images.splice(index, 1);
		if (gone) URL.revokeObjectURL(gone.url);
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		error = null;
		try {
			await api.post('/feedback', {
				kind,
				message: message.trim(),
				page: page.url.pathname,
				images: await Promise.all(images.map((image) => toBase64(image.blob)))
			});
			toast.success('Danke für dein Feedback!');
			feedbackDialog.open = false;
			reset();
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Senden fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open={feedbackDialog.open}>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Feedback senden</Dialog.Title>
			<Dialog.Description
				>Deine Nachricht geht direkt an das Offertio-Team, zusammen mit deinem Namen, deiner E-Mail
				und der aktuellen Seite, damit wir antworten können.</Dialog.Description
			>
		</Dialog.Header>
		<form class="grid gap-4" onsubmit={submit}>
			<div class="space-y-1.5">
				<Label for="feedbackKind">Worum geht es?</Label>
				<NativeSelect id="feedbackKind" bind:value={kind}>
					<option value="problem">Etwas funktioniert nicht</option>
					<option value="idea">Idee oder Wunsch</option>
					<option value="question">Frage</option>
				</NativeSelect>
			</div>
			<div class="space-y-1.5">
				<Label for="feedbackMessage">Nachricht</Label>
				<Textarea id="feedbackMessage" rows={6} bind:value={message} maxlength={5000} required />
			</div>
			<div class="space-y-1.5">
				<span class="text-sm font-medium">Screenshots (optional, höchstens {MAX_IMAGES})</span>
				<div class="flex flex-wrap items-center gap-2">
					{#each images as image, i (image.url)}
						<div class="relative">
							<img
								src={image.url}
								alt="Screenshot {i + 1}"
								class="size-16 rounded-xl border border-border object-cover"
							/>
							<button
								type="button"
								class="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-inverse text-inverse-foreground"
								aria-label="Screenshot {i + 1} entfernen"
								onclick={() => remove(i)}
							>
								<X class="size-3" aria-hidden="true" />
							</button>
						</div>
					{/each}
					{#if images.length < MAX_IMAGES}
						<label
							class="flex size-16 cursor-pointer items-center justify-center rounded-xl border border-dashed border-border text-muted-foreground transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-muted/50"
							title="Bild hinzufügen"
						>
							<ImagePlus class="size-5" aria-hidden="true" />
							<span class="sr-only">Bild hinzufügen</span>
							<input
								type="file"
								accept="image/png,image/jpeg"
								multiple
								class="sr-only"
								onchange={pick}
							/>
						</label>
					{/if}
				</div>
			</div>
			{#if error}<p class="text-sm text-destructive-ink" role="alert">{error}</p>{/if}
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={() => (feedbackDialog.open = false)}
					>Abbrechen</Button
				>
				<Button type="submit" disabled={busy || reading}>{busy ? 'Senden …' : 'Senden'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
