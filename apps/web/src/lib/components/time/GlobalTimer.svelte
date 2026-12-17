<script lang="ts">
	import type { RunningTimerView } from '$lib/api/types';
	import { chf } from '$lib/format';
	import { formatElapsed, liveValue } from '$lib/time/timer';
	import TimerControls from '$lib/components/time/TimerControls.svelte';
	import TimerTicker from '$lib/components/time/TimerTicker.svelte';

	/** Bar above the mobile nav on phones, pill in the corner from md upwards. */
	let { running }: { running: RunningTimerView } = $props();

	let billable = $state(true);
	const rate = $derived(running.project?.hourlyRate ?? 0);
</script>

{#if running.timer}
	<!-- 3.7rem is the height of MobileNav without its safe-area padding. -->
	<section
		aria-label="Laufender Timer"
		class="surface-chrome fixed inset-x-0 bottom-[calc(3.7rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-2 border-t border-sidebar-border py-1.5 pr-1.5 pl-3 md:inset-x-auto md:right-6 md:bottom-6 md:max-w-md md:gap-3 md:rounded-full md:border md:pl-4 md:shadow-lg"
	>
		<span
			class="size-2.5 shrink-0 animate-pulse rounded-full motion-reduce:animate-none {running
				.project?.color
				? ''
				: 'bg-success'}"
			style={running.project?.color ? `background: ${running.project.color}` : undefined}
			aria-hidden="true"
		></span>
		<TimerTicker startedAt={running.timer.startedAt}>
			{#snippet children(seconds)}
				<span class="flex shrink-0 flex-col">
					<span class="text-sm/4 font-semibold tabular-nums" role="timer" aria-label="Laufzeit"
						>{formatElapsed(seconds)}</span
					>
					{#if billable && rate > 0}
						<span class="text-[11px]/3.5 text-muted-foreground tabular-nums" title="Wert bis jetzt"
							>{chf(liveValue(rate, seconds))}</span
						>
					{/if}
				</span>
			{/snippet}
		</TimerTicker>
		<a
			href="/zeit/projekte/{running.timer.projectId}"
			class="min-w-0 flex-1 truncate text-sm text-muted-foreground hover:text-foreground hover:underline focus-visible:underline"
			>{running.project?.name ?? 'Projekt'}{running.task ? ` · ${running.task.name}` : ''}</a
		>
		<TimerControls {running} bind:billable />
	</section>
{/if}
