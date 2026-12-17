<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { api, ApiError } from '$lib/api/client';
	import type { Member } from '$lib/api/types';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { createAutosave, type AutosaveState } from '$lib/setup/autosave';
	import SetupSaveStatus from './SetupSaveStatus.svelte';

	let { me, onsaved }: { me: Member; onsaved: (member: Member) => void } = $props();

	const initial = untrack(() => me);
	let firstName = $state(initial.firstName ?? '');
	let lastName = $state(initial.lastName ?? '');
	let problem = $state<string | null>(null);
	let status = $state<AutosaveState>('idle');

	const autosave = createAutosave({
		onstate: (s) => (status = s),
		save: async () => {
			try {
				const updated = await api.patch<Member>('/me', {
					firstName: firstName.trim() || null,
					lastName: lastName.trim() || null
				});
				problem = null;
				onsaved(updated);
				return true;
			} catch (e) {
				problem = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
				return false;
			}
		}
	});

	onDestroy(() => void autosave.flush());
	export const flush = () => autosave.flush();
</script>

<Card.Root>
	<Card.Content class="space-y-6">
		<div class="space-y-2">
			<p class="text-sm">
				In rund fünf Minuten ist alles bereit für deine erste QR-Rechnung. Rechts siehst du dabei
				laufend, wie dein Dokument aussieht.
			</p>
			<ul class="list-inside list-disc space-y-1 text-sm text-muted-foreground">
				<li>
					Jeder Schritt speichert sofort, du kannst jederzeit aufhören und später weitermachen.
				</li>
				<li>Alles lässt sich später in den Einstellungen ändern.</li>
				<li>Du kannst jeden Schritt überspringen.</li>
			</ul>
		</div>

		<form
			class="grid gap-4 sm:grid-cols-2"
			oninput={() => autosave.schedule()}
			onsubmit={(e) => e.preventDefault()}
		>
			<div class="space-y-1.5">
				<Label for="setupFirst">Vorname</Label>
				<Input id="setupFirst" autocomplete="given-name" bind:value={firstName} />
			</div>
			<div class="space-y-1.5">
				<Label for="setupLast">Nachname</Label>
				<Input id="setupLast" autocomplete="family-name" bind:value={lastName} />
			</div>
			<p class="text-xs text-muted-foreground sm:col-span-2">
				Damit weiss Offertio, wie es dich ansprechen soll. Auf Dokumenten erscheint dein Name nur,
				wenn du das so einstellst.
			</p>
		</form>
		{#if problem}<p class="text-sm text-destructive-ink" role="alert">{problem}</p>{/if}
		<SetupSaveStatus state={status} />
	</Card.Content>
</Card.Root>
