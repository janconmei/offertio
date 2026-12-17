<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ChevronDown } from '@lucide/svelte';

	let {
		title,
		subtitle,
		collapsed,
		ontoggle,
		filter,
		children
	}: {
		title: string;
		subtitle: string;
		collapsed: boolean;
		ontoggle: () => void;
		filter?: Snippet;
		children: Snippet;
	} = $props();
</script>

<section>
	<div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
		<button
			type="button"
			class="flex min-w-0 flex-1 items-center gap-2 rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
			aria-expanded={!collapsed}
			onclick={ontoggle}
		>
			<ChevronDown
				class="size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none {collapsed
					? '-rotate-90'
					: ''}"
				aria-hidden="true"
			/>
			<span class="min-w-0">
				<span class="block font-semibold">{title}</span>
				<span class="block truncate text-xs text-muted-foreground">{subtitle}</span>
			</span>
		</button>
		{#if filter && !collapsed}
			<div class="w-full sm:w-56">{@render filter()}</div>
		{/if}
	</div>
	{#if !collapsed}
		<div class="grid gap-6 lg:grid-cols-2">{@render children()}</div>
	{/if}
</section>
