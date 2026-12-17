<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Card from '$lib/components/ui/card';

	let {
		title,
		wide = false,
		children
	}: { title: string; wide?: boolean; children: Snippet } = $props();
</script>

<Card.Root class={wide ? 'lg:col-span-2' : ''}>
	<Card.Header><Card.Title>{title}</Card.Title></Card.Header>
	<Card.Content>{@render children()}</Card.Content>
</Card.Root>
