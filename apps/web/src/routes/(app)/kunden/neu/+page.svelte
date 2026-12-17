<script lang="ts">
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import ClientForm from '$lib/components/clients/ClientForm.svelte';

	let { data } = $props();
</script>

<svelte:head><title>Neuer Kunde – Offertio</title></svelte:head>
<PageHeader title="Neuer Kunde" description="Adresse, Kontakt und Vorbelegungen." />
<ClientForm tagSuggestions={data.tagSuggestions} />
