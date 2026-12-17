<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div
	bind:this={ref}
	data-slot="card-title"
	role="heading"
	aria-level={2}
	class={cn('text-base leading-snug font-medium group-data-[size=sm]/card:text-sm', className)}
	{...restProps}
>
	{@render children?.()}
</div>
