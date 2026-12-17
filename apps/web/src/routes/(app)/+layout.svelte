<script lang="ts">
	import Sidebar from '$lib/components/layout/Sidebar.svelte';
	import MobileNav from '$lib/components/layout/MobileNav.svelte';
	import GlobalTimer from '$lib/components/time/GlobalTimer.svelte';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { afterNavigate, invalidate, invalidateAll } from '$app/navigation';
	import { api, apiGeneration, clearApiCache, forgetCached } from '$lib/api/client';
	import { createDailySweep, type SweepResult } from '$lib/api/daily-sweep';
	import { todayZurich } from '$lib/format';
	import { pageShowsTimer } from '$lib/time/timer';
	import { cn } from '$lib/utils';
	import { initAppearance } from '$lib/theme.svelte';
	import { Toaster } from '$lib/components/ui/sonner';
	import ConfirmDialog from '$lib/confirm/ConfirmDialog.svelte';
	import FeedbackDialog from '$lib/components/FeedbackDialog.svelte';

	let { data, children } = $props();
	onMount(initAppearance);

	const sweep = createDailySweep({
		storage: {
			getItem: (key) => sessionStorage.getItem(key),
			setItem: (key, value) => sessionStorage.setItem(key, value)
		},
		today: todayZurich,
		run: () => api.post<SweepResult>('/maintenance/sweep', {}),
		refresh: () => {
			clearApiCache();
			return invalidateAll();
		}
	});
	// Most writes invalidate everything; a write followed by goto() only reaches this.
	let seenGeneration = apiGeneration();
	afterNavigate(() => {
		void sweep();
		if (apiGeneration() === seenGeneration) return;
		seenGeneration = apiGeneration();
		void invalidate('app:trash');
	});

	const timerFloats = $derived(data.running.timer !== null && !pageShowsTimer(page.url.pathname));
	// The timer may have been started or stopped on another device in the meantime.
	function refreshTimer() {
		if (document.visibilityState !== 'visible') return;
		forgetCached('/timer');
		void invalidate('app:timer');
	}
</script>

<svelte:document onvisibilitychange={refreshTimer} />

<div class="flex min-h-svh">
	<Sidebar email={data.user.email} trashCount={data.trashCount} />
	<div class="flex min-w-0 flex-1 flex-col">
		<!-- Collapsing frees 11.5rem (w-64 to w-18); the content column grows by exactly that. -->
		<main
			class={cn(
				'ease-expo mx-auto w-full max-w-6xl flex-1 px-4 py-6 transition-[max-width] duration-200 motion-reduce:transition-none md:px-10 md:py-10 md:sidebar-collapsed:max-w-[83.5rem]',
				timerFloats ? 'pb-40 md:pb-24' : 'pb-24 md:pb-12'
			)}
		>
			{@render children()}
		</main>
	</div>
</div>
{#if timerFloats}<GlobalTimer running={data.running} />{/if}
<MobileNav timerRunning={data.running.timer !== null} />
<Toaster richColors position="top-right" />
<ConfirmDialog />
<FeedbackDialog />
