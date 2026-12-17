<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button';

	const title = $derived(
		page.status === 404
			? 'Nicht gefunden'
			: page.status === 403
				? 'Kein Zugriff'
				: 'Da ist etwas schiefgelaufen'
	);
	let canGoBack = $state(false);
	onMount(() => {
		canGoBack = history.length > 1;
	});
</script>

<svelte:head><title>{title} – Offertio</title></svelte:head>

<div class="mx-auto max-w-md py-16 text-center">
	<p class="text-sm font-medium text-muted-foreground tabular-nums">{page.status}</p>
	<h1 class="mt-2 text-2xl font-semibold tracking-tight">{title}</h1>
	<p class="mt-2 text-sm text-muted-foreground">
		{page.error?.message ?? 'Bitte versuche es nochmals.'}
	</p>
	{#if page.status === 404}
		<p class="mt-1 text-sm text-muted-foreground">
			Vielleicht wurde der Eintrag gelöscht oder der Link ist veraltet.
		</p>
	{/if}
	<div class="mt-6 flex justify-center gap-2">
		<Button href="/">Zum Dashboard</Button>
		{#if canGoBack}
			<Button variant="outline" onclick={() => history.back()}>Zurück</Button>
		{/if}
	</div>
</div>
