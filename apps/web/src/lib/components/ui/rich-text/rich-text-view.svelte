<script lang="ts">
	import {
		parseRichText,
		type RichBlock,
		type RichList,
		type RichParagraph,
		type RichText
	} from '$lib/rich-text';
	import { cn } from '$lib/utils.js';
	import { RICH_TEXT_CLASS } from './styles';

	let { value, class: className }: { value: string; class?: string } = $props();

	const doc = $derived(parseRichText(value));
	const textClass = (node: RichText) =>
		cn(
			node.marks?.some((m) => m.type === 'bold') && 'font-semibold',
			node.marks?.some((m) => m.type === 'italic') && 'italic'
		);
</script>

{#snippet paragraph(node: RichParagraph)}
	<p class="min-h-lh">
		{#each node.content ?? [] as inline, i (i)}
			{#if inline.type === 'hardBreak'}<br />{:else}<span class={textClass(inline)}
					>{inline.text}</span
				>{/if}
		{/each}
	</p>
{/snippet}

{#snippet list(node: RichList)}
	<svelte:element this={node.type === 'bulletList' ? 'ul' : 'ol'}>
		{#each node.content as item, i (i)}
			<li>
				{#each item.content as child, j (j)}{@render block(child)}{/each}
			</li>
		{/each}
	</svelte:element>
{/snippet}

{#snippet block(node: RichBlock)}
	{#if node.type === 'paragraph'}{@render paragraph(node)}{:else}{@render list(node)}{/if}
{/snippet}

<div class={cn(RICH_TEXT_CLASS, className)}>
	{#each doc.content as node, i (i)}{@render block(node)}{/each}
</div>
