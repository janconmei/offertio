<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { answerConfirm, confirmState } from './confirm.svelte';

	const open = $derived(confirmState.pending !== null);
</script>

<Dialog.Root
	{open}
	onOpenChange={(value) => {
		if (!value) answerConfirm(false);
	}}
>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{confirmState.pending?.title}</Dialog.Title>
			{#if confirmState.pending?.description}
				<Dialog.Description>{confirmState.pending.description}</Dialog.Description>
			{/if}
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="ghost" onclick={() => answerConfirm(false)}>Abbrechen</Button>
			<Button
				variant={confirmState.pending?.destructive ? 'destructive' : 'default'}
				onclick={() => answerConfirm(true)}
			>
				{confirmState.pending?.confirmLabel ?? 'Bestätigen'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
