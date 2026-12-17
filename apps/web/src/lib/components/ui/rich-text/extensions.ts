import StarterKit from '@tiptap/starter-kit';

/** Paragraphs, soft breaks, bold, italic and lists: what the PDF prints. */
export const richTextExtensions = [
	StarterKit.configure({
		blockquote: false,
		code: false,
		codeBlock: false,
		heading: false,
		horizontalRule: false,
		strike: false,
		underline: false,
		link: false,
		dropcursor: false,
		gapcursor: false,
		// Would append a paragraph on focus after a final list and mark a clean draft dirty.
		trailingNode: false
	})
];
