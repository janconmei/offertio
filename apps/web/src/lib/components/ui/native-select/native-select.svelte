<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLSelectAttributes } from 'svelte/elements';

	/**
	 * Native <select> styled like Input: same height, radius, border and focus ring, with
	 * a chevron instead of the browser arrow. Native on purpose: it works with the
	 * keyboard, on phones and in every appearance without a popover layer.
	 */
	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		size = 'default',
		children,
		...restProps
	}: WithElementRef<Omit<HTMLSelectAttributes, 'size'>> & { size?: 'default' | 'sm' } = $props();
</script>

<div data-slot="native-select" data-size={size} class={cn('relative w-full', className)}>
	<select
		bind:this={ref}
		bind:value
		class={cn(
			'h-9 w-full min-w-0 appearance-none truncate rounded-xl border border-input bg-card py-1 pr-9 pl-3 text-base shadow-xs transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30',
			size === 'sm' && 'h-8 rounded-lg pr-8 pl-2.5 text-[0.8rem] md:text-[0.8rem]'
		)}
		{...restProps}
	>
		{@render children?.()}
	</select>
	<ChevronDownIcon
		class={cn(
			'pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground',
			size === 'sm' && 'right-2.5 size-3.5'
		)}
		aria-hidden="true"
	/>
</div>
