<script lang="ts">
	import { onMount } from 'svelte';
	import { initAppearance } from '$lib/theme.svelte';
	import { Toaster } from '$lib/components/ui/sonner';
	import ConfirmDialog from '$lib/confirm/ConfirmDialog.svelte';

	let { children } = $props();
	onMount(initAppearance);
</script>

<div class="min-h-svh">{@render children()}</div>
<Toaster richColors position="top-right" />
<ConfirmDialog />
