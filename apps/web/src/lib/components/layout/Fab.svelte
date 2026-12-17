<script lang="ts">
	import { page } from '$app/state';
	import { pageShowsTimer } from '$lib/time/timer';
	import { Plus } from '@lucide/svelte';

	/** Round add button on phones. Sits above the mobile nav and, if shown, the timer bar. */
	let { label, href, onclick }: { label: string; href?: string; onclick?: () => void } = $props();

	const aboveTimer = $derived(
		Boolean(page.data['running']?.timer) && !pageShowsTimer(page.url.pathname)
	);
	const buttonClass = $derived(
		`fixed right-4 z-20 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg outline-none transition-transform focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 motion-reduce:transition-none md:hidden ${
			aboveTimer
				? 'bottom-[calc(7.5rem+env(safe-area-inset-bottom))]'
				: 'bottom-[calc(4.7rem+env(safe-area-inset-bottom))]'
		}`
	);
</script>

<!-- Keeps the last row of a list clear of the button. -->
<div class="h-16 md:hidden" aria-hidden="true"></div>
{#if href}
	<a {href} class={buttonClass} aria-label={label}><Plus class="size-6" aria-hidden="true" /></a>
{:else}
	<button type="button" class={buttonClass} aria-label={label} {onclick}>
		<Plus class="size-6" aria-hidden="true" />
	</button>
{/if}
