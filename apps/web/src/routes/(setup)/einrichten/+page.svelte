<script lang="ts">
	import { onMount } from 'svelte';
	import OffertioLogo from '$lib/components/layout/OffertioLogo.svelte';
	import SetupWizard from '$lib/components/setup/SetupWizard.svelte';
	import { Button } from '$lib/components/ui/button';
	import { markSetupSeen } from '$lib/setup/first-run';

	let { data } = $props();

	// Written only once the page is really on screen, so a failing wizard can never trap anyone.
	onMount(() => markSetupSeen(data.user.id));
</script>

<svelte:head><title>Einrichten – Offertio</title></svelte:head>

{#if data.wizard}
	<SetupWizard wizard={data.wizard} weiter={data.weiter} />
{:else}
	<main class="mx-auto flex min-h-svh max-w-md flex-col items-start justify-center gap-4 px-4">
		<OffertioLogo class="h-7 w-auto" />
		<h1 class="text-xl font-semibold">Die Einrichtung lässt sich gerade nicht laden</h1>
		<p class="text-sm text-muted-foreground">
			Das holen wir später nach. Du kommst trotzdem zu deiner App, die Einrichtung findest du in den
			Einstellungen wieder.
		</p>
		<Button href={data.weiter}>Weiter zur App</Button>
	</main>
{/if}
