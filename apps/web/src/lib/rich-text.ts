/**
 * Intro, notes and terms are stored as plain text or as Tiptap JSON. This module reads
 * both into the shape the editor and the read view accept, and writes back the smallest
 * form: text without formatting stays plain, so emails and exports keep working on it.
 * What it treats as unreadable matches the PDF: such text is shown as it is.
 */
export interface RichMark {
	type: 'bold' | 'italic';
}
export interface RichText {
	type: 'text';
	text: string;
	marks?: RichMark[];
}
export interface RichBreak {
	type: 'hardBreak';
}
export interface RichParagraph {
	type: 'paragraph';
	content?: (RichText | RichBreak)[];
}
export interface RichListItem {
	type: 'listItem';
	content: (RichParagraph | RichList)[];
}
export interface RichList {
	type: 'bulletList' | 'orderedList';
	content: RichListItem[];
}
export type RichBlock = RichParagraph | RichList;
export interface RichDoc {
	type: 'doc';
	content: RichBlock[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null;
const nodes = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

class Unreadable extends Error {}

const paragraphNode = (content: (RichText | RichBreak)[]): RichParagraph =>
	content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };

function readInline(node: unknown): RichText | RichBreak | null {
	if (!isRecord(node)) throw new Unreadable();
	if (node['type'] === 'hardBreak') return { type: 'hardBreak' };
	if (node['type'] !== 'text' || typeof node['text'] !== 'string') throw new Unreadable();
	// The editor's schema refuses empty text nodes.
	if (node['text'] === '') return null;
	const marks = nodes(node['marks'])
		.map((mark) => (isRecord(mark) ? mark['type'] : null))
		.filter((type): type is RichMark['type'] => type === 'bold' || type === 'italic')
		.map((type) => ({ type }));
	return marks.length > 0
		? { type: 'text', text: node['text'], marks }
		: { type: 'text', text: node['text'] };
}

function readParagraph(node: Record<string, unknown>): RichParagraph {
	return paragraphNode(
		nodes(node['content'])
			.map(readInline)
			.filter((n) => n !== null)
	);
}

function readList(node: Record<string, unknown>): RichList {
	const content = nodes(node['content']).map((item): RichListItem => {
		if (!isRecord(item) || item['type'] !== 'listItem') throw new Unreadable();
		const children = nodes(item['content']).map(readBlock);
		// A list item has to open with a paragraph.
		if (children[0]?.type !== 'paragraph') children.unshift(paragraphNode([]));
		return { type: 'listItem', content: children };
	});
	return { type: node['type'] as RichList['type'], content };
}

function readBlock(node: unknown): RichBlock {
	if (!isRecord(node)) throw new Unreadable();
	if (node['type'] === 'paragraph' || node['type'] === 'heading') return readParagraph(node);
	if (node['type'] === 'bulletList' || node['type'] === 'orderedList') return readList(node);
	throw new Unreadable();
}

function plainDoc(value: string): RichDoc {
	return {
		type: 'doc',
		content: value
			.split(/\r?\n/)
			.map((line) => paragraphNode(line ? [{ type: 'text', text: line }] : []))
	};
}

/** Stored text, in either form, as a document the editor accepts. */
export function parseRichText(value: string): RichDoc {
	let parsed: unknown;
	try {
		parsed = JSON.parse(value);
	} catch {
		return plainDoc(value);
	}
	if (!isRecord(parsed) || parsed['type'] !== 'doc') return plainDoc(value);
	try {
		const content = nodes(parsed['content'])
			.map(readBlock)
			// A list without items has nothing to show, and the schema refuses it.
			.filter((block) => block.type === 'paragraph' || block.content.length > 0);
		return { type: 'doc', content: content.length > 0 ? content : [paragraphNode([])] };
	} catch (e) {
		if (e instanceof Unreadable) return plainDoc(value);
		throw e;
	}
}

const paragraphText = (paragraph: RichParagraph) =>
	(paragraph.content ?? []).map((n) => (n.type === 'text' ? n.text : '\n')).join('');

const isUnformatted = (doc: RichDoc) =>
	doc.content.every(
		(block) =>
			block.type === 'paragraph' &&
			(block.content ?? []).every((n) => n.type === 'hardBreak' || !n.marks?.length)
	);

/** The editor's document in the form that is stored. */
export function serializeRichText(doc: RichDoc): string {
	if (!isUnformatted(doc)) return JSON.stringify(doc);
	const text = (doc.content as RichParagraph[]).map(paragraphText).join('\n');
	return text.trim() === '' ? '' : text;
}

/** Whether two stored texts show the same, whichever form they are in. */
export function sameRichText(a: string, b: string): boolean {
	return serializeRichText(parseRichText(a)) === serializeRichText(parseRichText(b));
}
