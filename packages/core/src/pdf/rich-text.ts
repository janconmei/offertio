import { z } from 'zod';
/**
 * Intro, notes and terms may be stored as Tiptap JSON or as plain text. This module
 * reads both into a small block model the PDF renderer draws. Supported: paragraphs,
 * soft line breaks, bullet and ordered lists (nested too), bold and italic.
 */
export interface RichRun {
	text: string;
	bold: boolean;
	italic: boolean;
}

export interface RichParagraph {
	text: string;
	/** The paragraph's text split where its formatting changes. */
	runs: RichRun[];
	/** Formatting of the first run. */
	bold: boolean;
	italic: boolean;
	/** "• " or "1. " for list items, empty otherwise. */
	prefix: string;
	indent: boolean;
	/** List depth: 0 outside a list, 1 in a list, 2 in a nested list and so on. */
	level: number;
}

const TiptapTextSchema = z.object({
	type: z.literal('text'),
	text: z.string(),
	marks: z.array(z.object({ type: z.string() })).optional()
});
const TiptapInlineSchema = z.union([TiptapTextSchema, z.object({ type: z.literal('hardBreak') })]);
const TiptapParagraphSchema = z.object({
	type: z.enum(['paragraph', 'heading']),
	content: z.array(TiptapInlineSchema).optional()
});
type TiptapParagraph = z.infer<typeof TiptapParagraphSchema>;

interface TiptapList {
	type: 'bulletList' | 'orderedList';
	content?:
		{ type: 'listItem'; content?: (TiptapParagraph | TiptapList)[] | undefined }[] | undefined;
}
const TiptapListSchema: z.ZodType<TiptapList> = z.lazy(() =>
	z.object({
		type: z.enum(['bulletList', 'orderedList']),
		content: z
			.array(
				z.object({
					type: z.literal('listItem'),
					content: z.array(z.union([TiptapParagraphSchema, TiptapListSchema])).optional()
				})
			)
			.optional()
	})
);
const TiptapDocSchema = z.object({
	type: z.literal('doc'),
	content: z.array(z.union([TiptapParagraphSchema, TiptapListSchema])).optional()
});
type TiptapDoc = z.infer<typeof TiptapDocSchema>;

/** Stored Tiptap JSON is user data: anything that does not match the shape renders as plain text. */
export function parseTiptap(content: string): TiptapDoc | null {
	try {
		const parsed = TiptapDocSchema.safeParse(JSON.parse(content));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

export function isRichText(content: string | null | undefined): boolean {
	return !!content && parseTiptap(content) !== null;
}

/** Plain text or Tiptap JSON -> paragraphs the renderer can draw. */
export function toParagraphs(content: string): RichParagraph[] {
	const doc = parseTiptap(content);
	if (!doc) {
		return content.split(/\r?\n/).map((text) => ({
			text,
			runs: text ? [{ text, bold: false, italic: false }] : [],
			bold: false,
			italic: false,
			prefix: '',
			indent: false,
			level: 0
		}));
	}
	const out: RichParagraph[] = [];
	for (const node of doc.content ?? []) {
		if (isList(node)) pushList(out, node, 1);
		else out.push(paragraph(node, '', 0));
	}
	return out;
}

const isList = (node: TiptapParagraph | TiptapList): node is TiptapList =>
	node.type === 'bulletList' || node.type === 'orderedList';

function pushList(out: RichParagraph[], list: TiptapList, level: number): void {
	let n = 1;
	for (const item of list.content ?? []) {
		let isFirst = true;
		for (const child of item.content ?? []) {
			if (isList(child)) {
				pushList(out, child, level + 1);
				continue;
			}
			const prefix = !isFirst ? '' : list.type === 'bulletList' ? '• ' : `${n}. `;
			out.push(paragraph(child, prefix, level));
			isFirst = false;
		}
		n += 1;
	}
}

/** Plain text for previews and e-mails. */
export function richTextToPlainText(content: string | null | undefined): string {
	if (!content) return '';
	return toParagraphs(content)
		.map((p) => `${p.prefix}${p.text}`)
		.join('\n');
}

function paragraph(node: TiptapParagraph, prefix: string, level: number): RichParagraph {
	const runs: RichRun[] = [];
	for (const inline of node.content ?? []) {
		const marks = inline.type === 'text' ? (inline.marks ?? []) : [];
		const run = {
			text: inline.type === 'text' ? inline.text : '\n',
			bold: marks.some((m) => m.type === 'bold'),
			italic: marks.some((m) => m.type === 'italic')
		};
		const previous = runs.at(-1);
		if (previous && previous.bold === run.bold && previous.italic === run.italic) {
			previous.text += run.text;
		} else {
			runs.push(run);
		}
	}
	return {
		text: runs.map((r) => r.text).join(''),
		runs,
		bold: runs[0]?.bold ?? false,
		italic: runs[0]?.italic ?? false,
		prefix,
		indent: level > 0,
		level
	};
}
