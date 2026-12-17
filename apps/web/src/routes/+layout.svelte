<script lang="ts">
	import '../app.css';
	import { dev } from '$app/environment';
	import { injectAnalytics } from '@vercel/analytics/sveltekit';
	import { withoutQuery } from '$lib/usage-stats';

	let { children, data } = $props();

	// Once per page load; the setting cannot change while the page is open.
	// svelte-ignore state_referenced_locally
	if (!dev && data.instance.analytics) injectAnalytics({ beforeSend: withoutQuery });
</script>

{@render children()}
