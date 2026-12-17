<script lang="ts">
	import { onMount } from 'svelte';
	import { Editor } from '@tiptap/core';
	import { Bold, Italic, List, ListOrdered } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import { parseRichText, sameRichText, serializeRichText, type RichDoc } from '$lib/rich-text';
	import { cn } from '$lib/utils.js';
	import { richTextExtensions } from './extensions';
	import { RICH_TEXT_CLASS } from './styles';

	let {
		value = $bindable(''),
		labelledby,
		label,
		placeholder,
		class: className,
		oninput
	}: {
		value?: string;
		/** Id of the visible label; `label` names the field when there is none. */
		labelledby?: string;
		label?: string;
		placeholder?: string;
		class?: string;
		oninput?: () => void;
	} = $props();

	let element = $state<HTMLDivElement | null>(null);
	let editor = $state.raw<Editor | null>(null);
	// Bumped on every transaction: the toolbar reads marks from the editor, which is not reactive.
	let revision = $state(0);
	// The last value this component knows about, so its own edits do not reload the editor.
	let known = '';

	const stored = (instance: Editor) => serializeRichText(instance.getJSON() as RichDoc);

	onMount(() => {
		known = value;
		const instance = new Editor({
			element,
			extensions: richTextExtensions,
			content: parseRichText(value),
			editorProps: {
				attributes: {
					role: 'textbox',
					'aria-multiline': 'true',
					...(labelledby ? { 'aria-labelledby': labelledby } : {}),
					...(label ? { 'aria-label': label } : {}),
					class: cn('min-h-16 px-3 py-2 text-base outline-none md:text-sm', RICH_TEXT_CLASS)
				}
			},
			onTransaction: () => {
				revision += 1;
			},
			onUpdate: ({ editor: updated }) => {
				known = stored(updated);
				value = known;
				oninput?.();
			}
		});
		editor = instance;
		return () => instance.destroy();
	});

	// A change from outside, such as restoring the standard text.
	$effect(() => {
		const next = value;
		if (!editor || next === known) return;
		known = next;
		if (!sameRichText(next, stored(editor))) {
			editor.commands.setContent(parseRichText(next), { emitUpdate: false });
		}
	});

	const active = (name: string) => {
		void revision;
		return editor?.isActive(name) ?? false;
	};
	const isEmpty = $derived.by(() => {
		void revision;
		return editor ? editor.isEmpty : value === '';
	});

	const tools = [
		{ name: 'bold', label: 'Fett', icon: Bold, run: (e: Editor) => e.chain().focus().toggleBold() },
		{
			name: 'italic',
			label: 'Kursiv',
			icon: Italic,
			run: (e: Editor) => e.chain().focus().toggleItalic()
		},
		{
			name: 'bulletList',
			label: 'Aufzählung',
			icon: List,
			run: (e: Editor) => e.chain().focus().toggleBulletList()
		},
		{
			name: 'orderedList',
			label: 'Nummerierte Liste',
			icon: ListOrdered,
			run: (e: Editor) => e.chain().focus().toggleOrderedList()
		}
	];
</script>

<div
	data-slot="rich-text"
	class={cn(
		'overflow-hidden rounded-xl border border-input bg-card shadow-xs transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30 dark:bg-input/30',
		className
	)}
>
	<div class="flex items-center gap-0.5 border-b border-border p-1">
		{#each tools as tool (tool.name)}
			{@const Icon = tool.icon}
			<Button
				size="icon-sm"
				variant={active(tool.name) ? 'secondary' : 'ghost'}
				title={tool.label}
				aria-label={tool.label}
				aria-pressed={active(tool.name)}
				disabled={!editor}
				onmousedown={(e: MouseEvent) => e.preventDefault()}
				onclick={() => editor && tool.run(editor).run()}
			>
				<Icon class="size-4" aria-hidden="true" />
			</Button>
		{/each}
	</div>
	<div class="relative">
		{#if placeholder && isEmpty}
			<p
				class="pointer-events-none absolute top-2 left-3 text-base text-muted-foreground md:text-sm"
				aria-hidden="true"
			>
				{placeholder}
			</p>
		{/if}
		<div bind:this={element}></div>
	</div>
</div>
