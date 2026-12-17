<script lang="ts">
	import { page } from '$app/state';
	import { APPEARANCE_LABELS, nextAppearance, setAppearance, theme } from '$lib/theme.svelte';
	import { sidebar, toggleSidebar } from '$lib/sidebar.svelte';
	import { cn } from '$lib/utils';
	import { Button } from '$lib/components/ui/button';
	import OffertioLogo from '$lib/components/layout/OffertioLogo.svelte';
	import { feedbackDialog } from '$lib/feedback/state.svelte';
	import { trashBadge } from '$lib/trash';
	import {
		BarChart3,
		Clock,
		FileDown,
		FileText,
		HelpCircle,
		LayoutDashboard,
		LogOut,
		MessageSquare,
		Moon,
		PanelLeftClose,
		PanelLeftOpen,
		Sparkles,
		Package,
		Settings,
		Sun,
		Trash2,
		Users,
		Wallet
	} from '@lucide/svelte';

	let { email = null, trashCount = 0 }: { email?: string | null; trashCount?: number } = $props();

	const sections = [
		{
			title: null,
			items: [
				{ href: '/', label: 'Dashboard', icon: LayoutDashboard },
				{ href: '/dokumente', label: 'Dokumente', icon: FileText },
				{ href: '/zeit', label: 'Zeiterfassung', icon: Clock },
				{ href: '/ausgaben', label: 'Ausgaben', icon: Wallet }
			]
		},
		{
			title: 'Daten',
			items: [
				{ href: '/kunden', label: 'Kunden', icon: Users },
				{ href: '/artikel', label: 'Artikel', icon: Package }
			]
		},
		{
			title: 'System',
			items: [
				{ href: '/analysen', label: 'Analysen', icon: BarChart3 },
				{ href: '/daten', label: 'Import/Export', icon: FileDown },
				{ href: '/papierkorb', label: 'Papierkorb', icon: Trash2 }
			]
		}
	];

	const footer = [
		{ href: '/hilfe', label: 'Hilfe', icon: HelpCircle },
		{ href: '/einstellungen', label: 'Einstellungen', icon: Settings }
	];

	function isActive(href: string): boolean {
		const path = page.url.pathname;
		return href === '/' ? path === '/' : path.startsWith(href);
	}

	const linkClass = (active: boolean) =>
		cn(
			'group flex w-full items-center gap-3 rounded-xl px-4 py-2 text-[13.5px] font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
			active &&
				'bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_0_0_0_1px_var(--sidebar-border)]'
		);

	/** The label stays in the markup as sr-only text; sighted users get it as a tooltip. */
	const collapsedTitle = (label: string) => (sidebar.collapsed ? label : undefined);
	const labelClass =
		'min-w-0 truncate whitespace-nowrap transition-opacity duration-150 motion-reduce:transition-none sidebar-collapsed:opacity-0';
	const toggleLabel = $derived(
		sidebar.collapsed ? 'Navigation ausklappen' : 'Navigation einklappen'
	);
</script>

<aside
	class="surface-chrome ease-expo sticky top-0 hidden h-svh w-64 shrink-0 flex-col overflow-x-clip border-r border-sidebar-border text-sidebar-foreground transition-[width] duration-200 motion-reduce:transition-none md:flex sidebar-collapsed:w-18"
	aria-label="Hauptnavigation"
>
	<!-- The toggle stays at the left edge, aligned with the icons below, so it never moves while
	     the sidebar collapses; the logo beside it fades out. -->
	<div class="flex h-16 shrink-0 items-center gap-2 pl-5">
		<Button
			size="icon-sm"
			variant="ghost"
			class="shrink-0 text-muted-foreground"
			aria-label={toggleLabel}
			title={toggleLabel}
			onclick={toggleSidebar}
		>
			<PanelLeftClose class="size-4 sidebar-collapsed:hidden" aria-hidden="true" />
			<PanelLeftOpen class="hidden size-4 sidebar-collapsed:block" aria-hidden="true" />
		</Button>
		<a
			href="/"
			class="flex items-center text-primary transition-[opacity,visibility] duration-150 motion-reduce:transition-none sidebar-collapsed:invisible sidebar-collapsed:opacity-0"
		>
			<OffertioLogo class="h-7 w-auto" />
		</a>
	</div>
	<nav class="flex-1 space-y-6 overflow-x-hidden overflow-y-auto px-3 pb-4">
		{#each sections as section (section.title)}
			<div>
				{#if section.title}
					<p
						class="overflow-hidden px-4 pb-1.5 text-[11px] font-medium tracking-wider whitespace-nowrap text-muted-foreground uppercase transition-opacity duration-150 motion-reduce:transition-none sidebar-collapsed:opacity-0"
					>
						{section.title}
					</p>
				{/if}
				<ul class="space-y-0.5">
					{#each section.items as item (item.href)}
						{@const count = item.href === '/papierkorb' ? trashCount : 0}
						<li>
							<a
								href={item.href}
								data-sveltekit-preload-data={item.href === '/analysen' ? 'tap' : undefined}
								aria-current={isActive(item.href) ? 'page' : undefined}
								title={collapsedTitle(item.label)}
								class={linkClass(isActive(item.href))}
							>
								<span class="relative shrink-0">
									<item.icon
										class={cn(
											'size-4 text-muted-foreground transition-colors group-hover:text-sidebar-accent-foreground',
											isActive(item.href) && 'text-primary'
										)}
										aria-hidden="true"
									/>
									{#if count > 0}
										<span
											class="absolute -top-1.5 -right-2 hidden h-3.5 min-w-3.5 items-center justify-center rounded-full bg-muted px-0.5 text-[9px] font-medium text-muted-foreground tabular-nums sidebar-collapsed:flex"
											aria-hidden="true">{trashBadge(count, 9)}</span
										>
									{/if}
								</span>
								<span class={labelClass}>{item.label}</span>
								{#if count > 0}
									<span
										class="ml-auto rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums transition-opacity duration-150 motion-reduce:transition-none sidebar-collapsed:opacity-0"
										aria-hidden="true">{trashBadge(count, 99)}</span
									>
									<span class="sr-only">{count} Einträge</span>
								{/if}
							</a>
						</li>
					{/each}
				</ul>
			</div>
		{/each}
	</nav>
	<div class="border-t border-sidebar-border p-3">
		<ul class="space-y-0.5">
			<li>
				<button
					type="button"
					class={linkClass(false)}
					title={collapsedTitle('Feedback')}
					onclick={() => (feedbackDialog.open = true)}
				>
					<MessageSquare class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<span class={labelClass}>Feedback</span>
				</button>
			</li>
			{#each footer as item (item.href)}
				<li>
					<a
						href={item.href}
						aria-current={isActive(item.href) ? 'page' : undefined}
						title={collapsedTitle(item.label)}
						class={linkClass(isActive(item.href))}
					>
						<item.icon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
						<span class={labelClass}>{item.label}</span>
					</a>
				</li>
			{/each}
			<li>
				<button
					type="button"
					class={linkClass(false)}
					onclick={() => setAppearance(nextAppearance(theme.appearance))}
					title={collapsedTitle(`Darstellung: ${APPEARANCE_LABELS[theme.appearance]}`) ??
						'Darstellung wechseln'}
				>
					{#if theme.appearance === 'glass'}
						<Sparkles class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					{:else if theme.appearance === 'dark'}
						<Moon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					{:else}
						<Sun class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					{/if}
					<span class={labelClass}>Darstellung: {APPEARANCE_LABELS[theme.appearance]}</span>
				</button>
			</li>
		</ul>
		<form method="POST" action="/auth/logout" class="mt-2 border-t border-sidebar-border pt-2">
			<button
				type="submit"
				title={collapsedTitle('Abmelden')}
				class="flex w-full items-center gap-3 rounded-xl px-4 py-2 text-left text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
			>
				<LogOut class="size-4 shrink-0" aria-hidden="true" />
				<span class={labelClass}>{email ? `Abmelden · ${email}` : 'Abmelden'}</span>
			</button>
		</form>
	</div>
</aside>
