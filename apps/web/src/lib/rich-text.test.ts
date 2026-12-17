import { describe, expect, it } from 'vitest';
import { parseRichText, sameRichText, serializeRichText, type RichDoc } from './rich-text';

const text = (value: string, ...marks: string[]) => ({
	type: 'text',
	text: value,
	...(marks.length ? { marks: marks.map((type) => ({ type })) } : {})
});
const paragraph = (...content: unknown[]) => ({
	type: 'paragraph',
	...(content.length ? { content } : {})
});
const item = (...content: unknown[]) => ({ type: 'listItem', content });
const doc = (...content: unknown[]) => ({ type: 'doc', content }) as RichDoc;
const json = (...content: unknown[]) => JSON.stringify(doc(...content));

describe('parseRichText()', () => {
	it('turns plain text into one paragraph per line', () => {
		expect(parseRichText('Eins\n\nDrei')).toEqual(
			doc(paragraph(text('Eins')), paragraph(), paragraph(text('Drei')))
		);
	});

	it('gives an empty value one empty paragraph', () => {
		expect(parseRichText('')).toEqual(doc(paragraph()));
	});

	it('reads what the old editor stored, keeping only the marks the PDF prints', () => {
		expect(
			parseRichText(json(paragraph(text('A', 'bold', 'underline'), text('B', 'underline'))))
		).toEqual(doc(paragraph(text('A', 'bold'), text('B'))));
	});

	it('keeps lists, nested lists and soft breaks', () => {
		const stored = doc(paragraph(text('A'), { type: 'hardBreak' }, text('B')), {
			type: 'bulletList',
			content: [
				item(paragraph(text('Aussen')), {
					type: 'orderedList',
					content: [item(paragraph(text('Innen')))]
				})
			]
		});
		expect(parseRichText(JSON.stringify(stored))).toEqual(stored);
	});

	it('repairs what the editor schema would refuse', () => {
		expect(
			parseRichText(
				json(
					{ type: 'heading', attrs: { level: 1 }, content: [text('Titel')] },
					paragraph(text('')),
					{ type: 'bulletList', content: [item()] },
					{ type: 'orderedList' },
					{
						type: 'bulletList',
						content: [item({ type: 'bulletList', content: [item(paragraph(text('x')))] })]
					}
				)
			)
		).toEqual(
			doc(
				paragraph(text('Titel')),
				paragraph(),
				{ type: 'bulletList', content: [item(paragraph())] },
				{
					type: 'bulletList',
					content: [
						item(paragraph(), { type: 'bulletList', content: [item(paragraph(text('x')))] })
					]
				}
			)
		);
	});

	it('shows unreadable JSON as the text it is, as the PDF does', () => {
		const broken = '{"type":"doc","content":[';
		expect(parseRichText(broken)).toEqual(doc(paragraph(text(broken))));
		const unknown = json({ type: 'image', attrs: { src: 'x' } });
		expect(parseRichText(unknown)).toEqual(doc(paragraph(text(unknown))));
	});
});

describe('serializeRichText()', () => {
	it('stores unformatted text as plain text', () => {
		expect(
			serializeRichText(doc(paragraph(text('Eins')), paragraph(), paragraph(text('Drei'))))
		).toBe('Eins\n\nDrei');
		expect(serializeRichText(doc(paragraph(text('A'), { type: 'hardBreak' }, text('B'))))).toBe(
			'A\nB'
		);
	});

	it('stores an empty editor as an empty string', () => {
		expect(serializeRichText(doc(paragraph()))).toBe('');
		expect(serializeRichText(doc(paragraph(), paragraph()))).toBe('');
	});

	it('stores formatting as Tiptap JSON', () => {
		const bold = doc(paragraph(text('A', 'bold')));
		expect(serializeRichText(bold)).toBe(JSON.stringify(bold));
		const list = doc({ type: 'bulletList', content: [item(paragraph(text('A')))] });
		expect(serializeRichText(list)).toBe(JSON.stringify(list));
	});

	it('round-trips through parse', () => {
		for (const value of ['Zeile', 'A\n\nB', json(paragraph(text('A', 'italic')))]) {
			expect(serializeRichText(parseRichText(value))).toBe(value);
		}
	});
});

describe('sameRichText()', () => {
	it('compares what is shown, not how it is stored', () => {
		expect(sameRichText('Hallo', json(paragraph(text('Hallo'))))).toBe(true);
		expect(sameRichText('Hallo', json(paragraph(text('Hallo', 'bold'))))).toBe(false);
		expect(sameRichText('Hallo', 'Tschüss')).toBe(false);
	});
});
