<script lang="ts">
	import { page } from '$app/state';
	import AuthFrame from '$lib/components/auth/AuthFrame.svelte';
	import GoogleButton from '$lib/components/auth/GoogleButton.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import {
		authHref,
		callbackUrl,
		describeFailure,
		isUnknownAddress,
		linkErrorMessage,
		passwordErrorMessage
	} from '$lib/auth/messages';
	import { createSupabaseBrowserClient } from '$lib/supabase/browser';

	let { data } = $props();
	// svelte-ignore state_referenced_locally
	let method = $state<'link' | 'password'>(data.instance.loginLink ? 'link' : 'password');
	let email = $state('');
	let password = $state('');
	let sending = $state(false);
	let googleLoading = $state(false);
	let sent = $state(false);
	let error = $state<string | null>(null);
	const arrivalErrors: Record<string, string> = {
		link: 'Der Link ist ungültig oder abgelaufen. Melde dich mit einem neuen Link oder deinem Passwort an.',
		closed:
			'Für diese Adresse gibt es hier kein Konto, und neue Registrierungen sind nicht möglich.'
	};
	// Stays in the URL after a successful send, so it must give way to the confirmation.
	const message = $derived(
		sent ? null : (error ?? arrivalErrors[page.url.searchParams.get('error') ?? ''] ?? null)
	);

	const description = $derived.by(() => {
		const ways = [
			...(data.instance.loginLink ? ['Link'] : []),
			'Passwort',
			...(data.instance.googleLogin ? ['Google'] : [])
		];
		const last = ways.pop();
		return `Mit ${ways.length > 0 ? `${ways.join(', ')} oder ` : ''}${last}.`;
	});

	const methods = [
		{ value: 'link', label: 'Anmeldelink' },
		{ value: 'password', label: 'Passwort' }
	] as const;

	function setMethod(value: 'link' | 'password') {
		method = value;
		error = null;
	}

	async function sendMagicLink() {
		const supabase = createSupabaseBrowserClient();
		const { error: authError } = await supabase.auth.signInWithOtp({
			email: email.trim(),
			options: {
				emailRedirectTo: callbackUrl(page.url.origin, data.next),
				shouldCreateUser: data.instance.registrationOpen
			}
		});
		if (authError && !isUnknownAddress(authError)) error = linkErrorMessage(authError);
		else sent = true;
	}

	/** True once the browser is on its way to the app, so the form stays locked. */
	async function signInWithPassword(): Promise<boolean> {
		const supabase = createSupabaseBrowserClient();
		const { error: authError } = await supabase.auth.signInWithPassword({
			email: email.trim(),
			password
		});
		if (authError) {
			error = passwordErrorMessage(authError);
			return false;
		}
		// A full load, so the server reads the fresh session cookie.
		window.location.assign(data.next);
		return true;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		sending = true;
		error = null;
		let leaving = false;
		try {
			if (method === 'password') leaving = await signInWithPassword();
			else await sendMagicLink();
		} catch (e) {
			error = describeFailure(e);
		} finally {
			if (!leaving) sending = false;
		}
	}
</script>

<svelte:head>
	<title>Anmelden – Offertio</title>
</svelte:head>

{#snippet toRegistration()}
	Noch kein Konto?
	<a
		class="font-medium text-foreground underline underline-offset-3"
		href={authHref('/auth/registrieren', data.next)}>Registrieren</a
	>
{/snippet}

<AuthFrame
	title="Anmelden"
	{description}
	legalLinks={data.instance.legalLinks}
	mode="login"
	{sent}
	{sending}
	failed={message !== null}
	footer={data.instance.registrationOpen ? toRegistration : undefined}
>
	{#if message}
		<p class="text-sm text-destructive-ink" role="alert">{message}</p>
	{/if}
	{#if sent}
		<p class="text-sm" role="status">
			{#if data.instance.registrationOpen}
				Wir haben dir einen Anmeldelink an <strong>{email}</strong> geschickt.
			{:else}
				Gibt es zu <strong>{email}</strong> ein Konto, ist der Anmeldelink unterwegs.
			{/if}
			Prüfe auch den Spam-Ordner.
		</p>
		<Button variant="outline" class="w-full" onclick={() => (sent = false)}
			>Andere Adresse verwenden</Button
		>
	{:else}
		{#if data.instance.loginLink}
			<div class="flex rounded-full bg-muted p-0.5" role="group" aria-label="Anmeldeart">
				{#each methods as option (option.value)}
					<Button
						size="xs"
						variant="ghost"
						class="flex-1 {method === option.value
							? 'bg-card shadow-xs hover:bg-card'
							: 'text-muted-foreground'}"
						aria-pressed={method === option.value}
						onclick={() => setMethod(option.value)}>{option.label}</Button
					>
				{/each}
			</div>
		{/if}
		<form class="space-y-3" onsubmit={submit}>
			<div class="space-y-1.5">
				<Label for="email">E-Mail</Label>
				<Input
					id="email"
					type="email"
					name="email"
					autocomplete="email"
					required
					bind:value={email}
					placeholder="du@firma.ch"
				/>
			</div>
			{#if method === 'password'}
				<div class="space-y-1.5">
					<Label for="password">Passwort</Label>
					<Input
						id="password"
						type="password"
						name="password"
						autocomplete="current-password"
						required
						bind:value={password}
					/>
				</div>
			{/if}
			<Button type="submit" class="w-full" disabled={sending || googleLoading}>
				{#if method === 'password'}
					{sending ? 'Anmelden …' : 'Anmelden'}
				{:else}
					{sending ? 'Wird gesendet …' : 'Anmeldelink senden'}
				{/if}
			</Button>
			{#if method === 'password' && data.instance.loginLink}
				<p class="text-center text-xs text-muted-foreground">
					Passwort vergessen?
					<button
						type="button"
						class="font-medium text-foreground underline underline-offset-3"
						onclick={() => setMethod('link')}>Mit Anmeldelink einloggen</button
					>
				</p>
			{/if}
		</form>
		{#if data.instance.googleLogin}
			<GoogleButton
				label="Mit Google anmelden"
				next={data.next}
				disabled={sending}
				bind:loading={googleLoading}
				onerror={(text) => (error = text)}
			/>
		{/if}
	{/if}
</AuthFrame>
