<script lang="ts">
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import ClientForm from '$lib/components/clients/ClientForm.svelte';

	let { data } = $props();
</script>

<svelte:head><title>{data.client.name} bearbeiten – Offertio</title></svelte:head>
<PageHeader title="Kunde bearbeiten" description={data.client.name} />
{#key data.client.id}
	<ClientForm client={data.client} tagSuggestions={data.tagSuggestions} />
{/key}
