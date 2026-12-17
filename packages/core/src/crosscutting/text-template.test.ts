import { describe, expect, it } from 'vitest';
import {
	DEFAULT_TEMPLATES_DE,
	TEXT_TEMPLATE_KINDS,
	renderTemplate,
	templatePlaceholders
} from './text-template';

describe('renderTemplate()', () => {
	it('replaces known placeholders and tolerates whitespace', () => {
		expect(
			renderTemplate('Rechnung {{document.number}} an {{ client.name }} über {{document.total}}', {
				'document.number': 'INV-2026-001',
				'client.name': 'Beispiel AG',
				'document.total': 'CHF 1’234.50'
			})
		).toBe('Rechnung INV-2026-001 an Beispiel AG über CHF 1’234.50');
	});

	it('leaves unknown placeholders and missing values untouched', () => {
		expect(renderTemplate('{{foo.bar}} {{client.name}}', {})).toBe('{{foo.bar}} {{client.name}}');
	});

	it('lists the placeholders a template uses', () => {
		expect(
			templatePlaceholders('{{client.name}} {{client.name}} {{document.due_date}} {{nope}}')
		).toEqual(['client.name', 'document.due_date']);
	});
});

describe('default German templates', () => {
	it('exist for every kind and never use ß', () => {
		for (const kind of TEXT_TEMPLATE_KINDS) {
			const body = DEFAULT_TEMPLATES_DE[kind];
			expect(body.length).toBeGreaterThan(10);
			expect(body).not.toContain('ß');
		}
	});
});
