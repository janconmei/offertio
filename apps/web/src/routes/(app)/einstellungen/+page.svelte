<script lang="ts">
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import OrganisationForm from '$lib/components/settings/OrganisationForm.svelte';
	import NumberSequences from '$lib/components/settings/NumberSequences.svelte';
	import TextTemplates from '$lib/components/settings/TextTemplates.svelte';
	import ProfileForm from '$lib/components/settings/ProfileForm.svelte';
	import { Button } from '$lib/components/ui/button';

	let { data } = $props();

	const tabs = [
		{ id: 'organisation', label: 'Organisation' },
		{ id: 'nummern', label: 'Nummernkreise' },
		{ id: 'vorlagen', label: 'Textvorlagen' },
		{ id: 'profil', label: 'Profil' }
	];
	const active = $derived(tabs.some((t) => t.id === data.tab) ? data.tab : 'organisation');
</script>

<svelte:head><title>Einstellungen – Offertio</title></svelte:head>
<PageHeader title="Einstellungen" description="Absender, Zahlungsangaben, Nummern und Vorlagen.">
	{#snippet actions()}
		<Button variant="outline" href="/einrichten">Einrichtung öffnen</Button>
	{/snippet}
</PageHeader>

<nav
	class="-mx-4 -my-1 mb-3 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
	aria-label="Einstellungen"
>
	{#each tabs as tab (tab.id)}
		<Button
			size="sm"
			variant={active === tab.id ? 'secondary' : 'ghost'}
			class="shrink-0 {active === tab.id ? '' : 'text-muted-foreground'}"
			aria-current={active === tab.id ? 'page' : undefined}
			href="/einstellungen?tab={tab.id}">{tab.label}</Button
		>
	{/each}
</nav>

<!-- All tabs stay mounted: switching must not lose what was typed in another one. -->
<div hidden={active !== 'organisation'}>
	<OrganisationForm organisation={data.organisation} />
</div>
<div hidden={active !== 'nummern'}>
	<NumberSequences sequences={data.numberSequences} />
</div>
<div hidden={active !== 'vorlagen'}>
	<TextTemplates templates={data.templates} />
</div>
<div hidden={active !== 'profil'}>
	<ProfileForm me={data.me} members={data.members} email={data.email} />
</div>
