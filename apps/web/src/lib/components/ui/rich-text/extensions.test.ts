import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { parseRichText, serializeRichText, type RichDoc } from '$lib/rich-text';
import { richTextExtensions } from './extensions';

const schema = getSchema(richTextExtensions);

const asEditorJson = (doc: RichDoc) => schema.nodeFromJSON(doc).toJSON() as RichDoc;

const text = (value: string, ...marks: string[]) => ({
	type: 'text',
	text: value,
	...(marks.length ? { marks: marks.map((type) => ({ type })) } : {})
});
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });

describe('the editor schema', () => {
	it.each([
		['plain text', 'Zeile eins\n\nZeile drei'],
		['an empty value', ''],
		[
			'the old editor with underline',
			JSON.stringify({
				type: 'doc',
				content: [paragraph(text('A', 'bold', 'underline'), { type: 'hardBreak' }, text('B'))]
			})
		],
		[
			'a list item that opens with a list',
			JSON.stringify({
				type: 'doc',
				content: [
					{
						type: 'bulletList',
						content: [
							{
								type: 'listItem',
								content: [
									{
										type: 'orderedList',
										content: [{ type: 'listItem', content: [paragraph(text('x'))] }]
									}
								]
							}
						]
					}
				]
			})
		],
		[
			'a heading',
			JSON.stringify({ type: 'doc', content: [{ type: 'heading', content: [text('T')] }] })
		]
	])('accepts %s after parsing', (_name, value) => {
		const node = schema.nodeFromJSON(parseRichText(value));
		expect(() => node.check()).not.toThrow();
	});

	it('stores what the editor reports the same way, list attributes and all', () => {
		const stored = JSON.stringify({
			type: 'doc',
			content: [
				{ type: 'orderedList', content: [{ type: 'listItem', content: [paragraph(text('A'))] }] }
			]
		});
		const fromEditor = asEditorJson(parseRichText(stored));
		expect(serializeRichText(parseRichText(serializeRichText(fromEditor)))).toBe(
			serializeRichText(parseRichText(stored))
		);
	});

	it('keeps text without formatting plain after a pass through the editor', () => {
		expect(serializeRichText(asEditorJson(parseRichText('A\n\nB')))).toBe('A\n\nB');
	});
});
