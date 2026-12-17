<script lang="ts">
	import { tick } from 'svelte';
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
		MIN_PASSWORD_LENGTH,
		signUpErrorMessage,
		validateRegistration
	} from '$lib/auth/messages';
	import { createSupabaseBrowserClient } from '$lib/supabase/browser';

	let { data } = $props();
	let email = $state('');
	let password = $state('');
	let confirm = $state('');
	let sending = $state(false);
	let googleLoading = $state(false);
	let sent = $state(false);
	let error = $state<string | null>(null);
	let errors = $state<Record<string, string>>({});

	const invalid = (id: string) =>
		errors[id] ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {};

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = event.currentTarget as HTMLFormElement;
		error = null;
		errors = validateRegistration({ email, password, confirm });
		if (Object.keys(errors).length > 0) {
			await tick();
			form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
			return;
		}
		sending = true;
		let leaving = false;
		try {
			const supabase = createSupabaseBrowserClient();
			const { data: result, error: authError } = await supabase.auth.signUp({
				email: email.trim(),
				password,
				options: { emailRedirectTo: callbackUrl(page.url.origin, data.next) }
			});
			if (authError) {
				error = signUpErrorMessage(authError);
			} else if (result.session) {
				// Only when the project does not require e-mail confirmation.
				leaving = true;
				window.location.assign(data.next);
			} else {
				sent = true;
			}
		} catch (e) {
			error = describeFailure(e);
		} finally {
			if (!leaving) sending = false;
		}
	}
</script>

<svelte:head>
	<title>Registrieren – Offertio</title>
</svelte:head>

{#snippet fieldError(id: string)}
	{#if errors[id]}<p id="{id}-error" class="text-xs text-destructive-ink">{errors[id]}</p>{/if}
{/snippet}

<AuthFrame
	title="Konto erstellen"
	description={data.instance.googleLogin
		? 'Mit E-Mail und Passwort oder mit Google.'
		: 'Mit E-Mail und Passwort.'}
	legalLinks={data.instance.legalLinks}
	mode="register"
	{sent}
	{sending}
	failed={error !== null || Object.keys(errors).length > 0}
>
	{#if error}
		<p class="text-sm text-destructive-ink" role="alert">{error}</p>
	{/if}
	{#if sent}
		<p class="text-sm" role="status">
			Prüfe dein Postfach: Wir haben an <strong>{email}</strong> einen Bestätigungslink geschickt. Hast
			du mit dieser Adresse schon ein Konto, melde dich einfach an.
		</p>
		<Button variant="outline" class="w-full" onclick={() => (sent = false)}
			>Andere Adresse verwenden</Button
		>
	{:else}
		<form
			class="space-y-3"
			novalidate
			onsubmit={submit}
			oninput={(e) => delete errors[(e.target as HTMLElement).id]}
		>
			<div class="space-y-1.5">
				<Label for="email">E-Mail</Label>
				<Input
					id="email"
					type="email"
					name="email"
					autocomplete="email"
					required
					placeholder="du@firma.ch"
					bind:value={email}
					{...invalid('email')}
				/>
				{@render fieldError('email')}
			</div>
			<div class="space-y-1.5">
				<Label for="password">Passwort</Label>
				<Input
					id="password"
					type="password"
					name="password"
					autocomplete="new-password"
					required
					bind:value={password}
					{...invalid('password')}
				/>
				{#if errors['password']}
					{@render fieldError('password')}
				{:else}
					<p class="text-xs text-muted-foreground">Mindestens {MIN_PASSWORD_LENGTH} Zeichen.</p>
				{/if}
			</div>
			<div class="space-y-1.5">
				<Label for="confirm">Passwort bestätigen</Label>
				<Input
					id="confirm"
					type="password"
					name="confirm"
					autocomplete="new-password"
					required
					bind:value={confirm}
					{...invalid('confirm')}
				/>
				{@render fieldError('confirm')}
			</div>
			<Button type="submit" class="w-full" disabled={sending || googleLoading}>
				{sending ? 'Wird erstellt …' : 'Konto erstellen'}
			</Button>
		</form>
		{#if data.instance.googleLogin}
			<GoogleButton
				label="Mit Google registrieren"
				next={data.next}
				disabled={sending}
				bind:loading={googleLoading}
				onerror={(text) => (error = text)}
			/>
		{/if}
	{/if}
	{#snippet footer()}
		Bereits ein Konto?
		<a
			class="font-medium text-foreground underline underline-offset-3"
			href={authHref('/auth/login', data.next)}>Anmelden</a
		>
	{/snippet}
</AuthFrame>
