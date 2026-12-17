<script lang="ts">
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import { feedbackDialog } from '$lib/feedback/state.svelte';
	import { APPEARANCE_LABELS, nextAppearance, setAppearance, theme } from '$lib/theme.svelte';
	import {
		BarChart3,
		ChevronRight,
		FileDown,
		FolderKanban,
		HelpCircle,
		LogOut,
		MessageSquare,
		Moon,
		Package,
		Settings,
		Sparkles,
		Sun,
		Trash2,
		Users
	} from '@lucide/svelte';

	let { data } = $props();

	const sections = [
		{
			title: 'Daten',
			items: [
				{ href: '/kunden', label: 'Kunden', icon: Users },
				{ href: '/artikel', label: 'Artikel', icon: Package },
				{ href: '/zeit/projekte', label: 'Projekte', icon: FolderKanban }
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
	const listClass =
		'divide-y divide-border/70 surface-card overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]';
	const rowClass =
		'flex w-full items-center gap-3 px-4 py-3 text-left text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset';
</script>

<svelte:head><title>Mehr – Offertio</title></svelte:head>
<PageHeader title="Mehr" />

{#snippet links(items: typeof footer)}
	{#each items as item (item.href)}
		<li>
			<a href={item.href} class={rowClass}>
				<item.icon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				{item.label}
				<ChevronRight class="ml-auto size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
			</a>
		</li>
	{/each}
{/snippet}

<div class="space-y-6">
	{#each sections as section (section.title)}
		<section>
			<h2 class="pb-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
				{section.title}
			</h2>
			<ul class={listClass}>{@render links(section.items)}</ul>
		</section>
	{/each}

	<ul class={listClass}>
		<li>
			<button type="button" class={rowClass} onclick={() => (feedbackDialog.open = true)}>
				<MessageSquare class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				Feedback
				<ChevronRight class="ml-auto size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
			</button>
		</li>
		{@render links(footer)}
		<li>
			<button
				type="button"
				class={rowClass}
				onclick={() => setAppearance(nextAppearance(theme.appearance))}
			>
				{#if theme.appearance === 'glass'}
					<Sparkles class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				{:else if theme.appearance === 'dark'}
					<Moon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				{:else}
					<Sun class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				{/if}
				Darstellung: {APPEARANCE_LABELS[theme.appearance]}
			</button>
		</li>
		<li>
			<form method="POST" action="/auth/logout">
				<button type="submit" class={rowClass}>
					<LogOut class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<span class="min-w-0 truncate"
						>{data.user.email ? `Abmelden · ${data.user.email}` : 'Abmelden'}</span
					>
				</button>
			</form>
		</li>
	</ul>
</div>
