import { describe, expect, it } from 'vitest';
import { isRichText, richTextToPlainText, toParagraphs } from './rich-text';

const tiptap = JSON.stringify({
	type: 'doc',
	content: [
		{ type: 'paragraph', content: [{ type: 'text', text: 'Hallo', marks: [{ type: 'bold' }] }] },
		{
			type: 'bulletList',
			content: [
				{
					type: 'listItem',
					content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Eins' }] }]
				},
				{
					type: 'listItem',
					content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Zwei' }] }]
				}
			]
		},
		{
			type: 'orderedList',
			content: [
				{
					type: 'listItem',
					content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Erstens' }] }]
				}
			]
		},
		{ type: 'paragraph' }
	]
});

describe('rich text', () => {
	it('detects Tiptap JSON and keeps plain text as paragraphs', () => {
		expect(isRichText(tiptap)).toBe(true);
		expect(isRichText('Zahlbar innert 30 Tagen')).toBe(false);
		expect(isRichText(null)).toBe(false);
		expect(toParagraphs('Zeile 1\nZeile 2').map((p) => p.text)).toEqual(['Zeile 1', 'Zeile 2']);
	});

	it('flattens Tiptap into paragraphs with list prefixes and marks', () => {
		const paragraphs = toParagraphs(tiptap);
		expect(paragraphs.map((p) => [p.prefix, p.text, p.bold, p.indent])).toEqual([
			['', 'Hallo', true, false],
			['• ', 'Eins', false, true],
			['• ', 'Zwei', false, true],
			['1. ', 'Erstens', false, true],
			['', '', false, false]
		]);
		expect(richTextToPlainText(tiptap)).toBe('Hallo\n• Eins\n• Zwei\n1. Erstens\n');
	});

	const doc = (...content: unknown[]) => JSON.stringify({ type: 'doc', content });
	const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });
	const text = (value: string, ...marks: string[]) => ({
		type: 'text',
		text: value,
		...(marks.length ? { marks: marks.map((type) => ({ type })) } : {})
	});

	it('keeps formatting inside a paragraph as runs', () => {
		const [first] = toParagraphs(
			doc(
				paragraph(
					text('Bitte '),
					text('bis Freitag', 'bold'),
					text(' und '),
					text('sofort', 'italic', 'bold')
				)
			)
		);
		expect(first?.text).toBe('Bitte bis Freitag und sofort');
		expect(first?.runs).toEqual([
			{ text: 'Bitte ', bold: false, italic: false },
			{ text: 'bis Freitag', bold: true, italic: false },
			{ text: ' und ', bold: false, italic: false },
			{ text: 'sofort', bold: true, italic: true }
		]);
	});

	it('gives plain text a single unformatted run', () => {
		expect(toParagraphs('Zeile')[0]?.runs).toEqual([{ text: 'Zeile', bold: false, italic: false }]);
	});

	it('reads a soft line break instead of falling back to raw JSON', () => {
		const content = doc(paragraph(text('Oben'), { type: 'hardBreak' }, text('Unten')));
		expect(isRichText(content)).toBe(true);
		expect(toParagraphs(content).map((p) => p.text)).toEqual(['Oben\nUnten']);
	});

	it('reads nested lists, one level deeper each', () => {
		const item = (...content: unknown[]) => ({ type: 'listItem', content });
		const content = doc({
			type: 'bulletList',
			content: [
				item(paragraph(text('Aussen')), {
					type: 'orderedList',
					content: [item(paragraph(text('Innen')))]
				})
			]
		});
		expect(isRichText(content)).toBe(true);
		expect(toParagraphs(content).map((p) => [p.prefix, p.text, p.level])).toEqual([
			['• ', 'Aussen', 1],
			['1. ', 'Innen', 2]
		]);
	});

	it('treats anything else as plain text', () => {
		expect(isRichText(doc({ type: 'image' }))).toBe(false);
		expect(isRichText('{"type":"doc","content":[')).toBe(false);
	});
});
