<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Member } from '$lib/api/types';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Card from '$lib/components/ui/card';

	let { me, members, email }: { me: Member; members: Member[]; email: string | null } = $props();
	const initial = untrack(() => me);

	let firstName = $state(initial.firstName ?? '');
	let lastName = $state(initial.lastName ?? '');
	let busy = $state(false);

	const ROLE_LABELS: Record<string, string> = {
		owner: 'Inhaber:in',
		admin: 'Admin',
		member: 'Mitglied'
	};

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		try {
			await api.patch('/me', {
				firstName: firstName.trim() || null,
				lastName: lastName.trim() || null
			});
			toast.success('Profil gespeichert');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen');
		} finally {
			busy = false;
		}
	}
</script>

<div class="grid gap-6 md:grid-cols-2">
	<Card.Root>
		<Card.Header
			><Card.Title>Dein Profil</Card.Title><Card.Description
				>Der Name erscheint je nach Einstellung in der Absenderzeile.</Card.Description
			></Card.Header
		>
		<Card.Content>
			<form class="grid gap-4" onsubmit={submit}>
				<div class="space-y-1.5">
					<Label for="meFirst">Vorname</Label><Input
						id="meFirst"
						autocomplete="given-name"
						bind:value={firstName}
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="meLast">Nachname</Label><Input
						id="meLast"
						autocomplete="family-name"
						bind:value={lastName}
					/>
				</div>
				<div>
					<p class="text-sm font-medium">Anmelde-E-Mail</p>
					<p class="text-sm text-muted-foreground">{email ?? ''}</p>
				</div>
				<Button type="submit" class="justify-self-start" disabled={busy}
					>{busy ? 'Speichern …' : 'Speichern'}</Button
				>
			</form>
		</Card.Content>
	</Card.Root>
	<Card.Root>
		<Card.Header><Card.Title>Mitglieder</Card.Title></Card.Header>
		<Card.Content>
			<ul class="divide-y divide-border text-sm">
				{#each members as member (member.id)}
					<li class="flex items-center justify-between py-2">
						<span
							>{[member.firstName, member.lastName].filter(Boolean).join(' ') || 'Ohne Namen'}</span
						>
						<span class="text-muted-foreground">{ROLE_LABELS[member.role] ?? member.role}</span>
					</li>
				{/each}
			</ul>
		</Card.Content>
	</Card.Root>
</div>
