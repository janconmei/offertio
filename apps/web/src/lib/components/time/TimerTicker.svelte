<script lang="ts">
	import type { Snippet } from 'svelte';
	import { elapsedSeconds } from '$lib/time/timer';

	/** Hands the seconds since `startedAt` to its content, once a second. */
	let { startedAt, children }: { startedAt: string; children: Snippet<[number]> } = $props();

	let now = $state(Date.now());
	$effect(() => {
		now = Date.now();
		const handle = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(handle);
	});
</script>

{@render children(elapsedSeconds(startedAt, now))}
