<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as Dialog from '$lib/components/ui/dialog';

	let {
		open = $bindable(false),
		path,
		title,
		defaultTo = '',
		onsent
	}: {
		open?: boolean;
		/** API path that sends, e.g. /documents/{id}/send */
		path: string;
		title: string;
		defaultTo?: string;
		onsent: () => void | Promise<void>;
	} = $props();

	let to = $state('');
	let subject = $state('');
	let body = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);

	let loading = $state(false);

	// Seeds the form when the dialog opens; props are read untracked so later prop changes
	// do not wipe what the user typed.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			to = defaultTo;
			subject = '';
			body = '';
			error = null;
			void loadDraft(path);
		});
	});

	/** Subject and text as they would go out, so the user reads them before sending. */
	async function loadDraft(sendPath: string) {
		loading = true;
		try {
			const draft = await api.get<{ subject: string; body: string }>(`${sendPath}-draft`);
			if (!open || sendPath !== path) return;
			if (!subject) subject = draft.subject;
			if (!body) body = draft.body;
		} catch {
			error = 'Der Text konnte nicht geladen werden. Du kannst ihn selbst schreiben.';
		} finally {
			loading = false;
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		error = null;
		try {
			await api.post(path, {
				to: to.trim(),
				subject: subject.trim(),
				body
			});
			toast.success(`E-Mail an ${to.trim()} gesendet`);
			open = false;
			await onsent();
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Senden fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description
				>Das PDF hängt automatisch an. Prüfe den Text aus deiner Vorlage und passe ihn für diese
				E-Mail an.</Dialog.Description
			>
		</Dialog.Header>
		<form class="grid gap-4" onsubmit={submit}>
			<div class="space-y-1.5">
				<Label for="mailTo">Empfänger</Label><Input
					id="mailTo"
					type="email"
					bind:value={to}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="mailSubject">Betreff</Label><Input
					id="mailSubject"
					bind:value={subject}
					maxlength={500}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="mailBody">Text</Label><Textarea
					id="mailBody"
					rows={9}
					bind:value={body}
					maxlength={10000}
					required
					aria-busy={loading}
					placeholder={loading ? 'Text wird geladen …' : undefined}
				/>
				<a
					href="/einstellungen?tab=vorlagen"
					class="inline-block text-xs text-muted-foreground underline underline-offset-3 hover:text-foreground"
					onclick={() => (open = false)}>E-Mail-Vorlage bearbeiten</a
				>
			</div>
			{#if error}<p class="text-sm text-destructive-ink" role="alert">{error}</p>{/if}
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy || loading}>{busy ? 'Senden …' : 'Senden'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
