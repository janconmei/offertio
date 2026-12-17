<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button';
	import { callbackUrl, describeFailure } from '$lib/auth/messages';
	import { createSupabaseBrowserClient } from '$lib/supabase/browser';

	/** Google signs in existing users and creates an account for new ones. */
	let {
		label,
		next,
		disabled = false,
		loading = $bindable(false),
		onerror
	}: {
		label: string;
		next: string;
		disabled?: boolean;
		loading?: boolean;
		onerror: (message: string) => void;
	} = $props();

	async function start() {
		loading = true;
		try {
			const supabase = createSupabaseBrowserClient();
			const { error } = await supabase.auth.signInWithOAuth({
				provider: 'google',
				options: { redirectTo: callbackUrl(page.url.origin, next) }
			});
			if (error) {
				onerror('Anmeldung mit Google nicht möglich.');
				loading = false;
			}
		} catch (e) {
			onerror(describeFailure(e));
			loading = false;
		}
	}
</script>

<!-- Coming back from Google restores this page from the back/forward cache. -->
<svelte:window
	onpageshow={(e) => {
		if (e.persisted) loading = false;
	}}
/>

<div class="flex items-center gap-3 text-xs text-muted-foreground">
	<span class="h-px flex-1 bg-border"></span>
	oder
	<span class="h-px flex-1 bg-border"></span>
</div>
<Button variant="outline" class="w-full" disabled={loading || disabled} onclick={start}>
	<svg viewBox="0 0 18 18" class="size-4" aria-hidden="true">
		<path
			fill="#4285F4"
			d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"
		/>
		<path
			fill="#34A853"
			d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"
		/>
		<path
			fill="#FBBC05"
			d="M3.97 10.71a5.41 5.41 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l3.01-2.33Z"
		/>
		<path
			fill="#EA4335"
			d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.96l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"
		/>
	</svg>
	{loading ? 'Wird weitergeleitet …' : label}
</Button>
