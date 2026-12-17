<script lang="ts">
	import { page } from '$app/state';
	import { cn } from '$lib/utils';
	import { Clock, FileText, LayoutDashboard, Menu, Wallet } from '@lucide/svelte';

	let { timerRunning = false }: { timerRunning?: boolean } = $props();

	const items = [
		{ href: '/', label: 'Start', icon: LayoutDashboard },
		{ href: '/dokumente', label: 'Dokumente', icon: FileText },
		{ href: '/zeit', label: 'Zeit', icon: Clock },
		{ href: '/ausgaben', label: 'Ausgaben', icon: Wallet },
		{ href: '/mehr', label: 'Mehr', icon: Menu }
	];

	function isActive(href: string): boolean {
		const path = page.url.pathname;
		return href === '/' ? path === '/' : path.startsWith(href);
	}
	// Pages reached through "Mehr" have no tab of their own, so the tab stands in for them.
	const moreHighlighted = $derived(!items.slice(0, 4).some((i) => isActive(i.href)));
</script>

<nav
	class="surface-chrome fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-sidebar-border pb-[env(safe-area-inset-bottom)] md:hidden"
	aria-label="Navigation"
>
	{#each items as item (item.href)}
		<a
			href={item.href}
			aria-current={isActive(item.href) ? 'page' : undefined}
			class={cn(
				'flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium text-muted-foreground transition-colors',
				(item.href === '/mehr' ? moreHighlighted : isActive(item.href)) && 'text-primary'
			)}
		>
			<span class="relative">
				<item.icon class="size-5" aria-hidden="true" />
				{#if item.href === '/zeit' && timerRunning}
					<span
						class="absolute -top-0.5 -right-0.5 size-2 animate-pulse rounded-full bg-success motion-reduce:animate-none"
						aria-hidden="true"
					></span>
					<span class="sr-only">Timer läuft</span>
				{/if}
			</span>
			<span>{item.label}</span>
		</a>
	{/each}
</nav>
