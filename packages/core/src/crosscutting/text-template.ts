import { z } from 'zod';
import { LanguageSchema, RichTextSchema } from '../shared/schemas';
import { EntityBaseSchema } from '../entities/base';

export const TEXT_TEMPLATE_KINDS = [
	'intro',
	'terms',
	'reminder_1',
	'reminder_2',
	'reminder_3',
	'email_document',
	'email_reminder',
	'email_receipt'
] as const;
export type TextTemplateKind = (typeof TEXT_TEMPLATE_KINDS)[number];
export const TextTemplateKindSchema = z.enum(TEXT_TEMPLATE_KINDS);

export const TextTemplateSchema = EntityBaseSchema.extend({
	kind: TextTemplateKindSchema,
	language: LanguageSchema,
	name: z.string().trim().max(100).nullable(),
	body: RichTextSchema
});
export type TextTemplate = z.infer<typeof TextTemplateSchema>;

/** Placeholders the templates may use; everything else is left untouched. */
export const TEMPLATE_PLACEHOLDERS = [
	'client.name',
	'document.type',
	'document.number',
	'document.total',
	'document.due_date'
] as const;
export type TemplatePlaceholder = (typeof TEMPLATE_PLACEHOLDERS)[number];

export type TemplateValues = Partial<Record<TemplatePlaceholder, string>>;

const PLACEHOLDER = /\{\{\s*([a-z_.]+)\s*\}\}/g;

/** Replaces {{client.name}} and friends; unknown or missing values stay as written. */
export function renderTemplate(body: string, values: TemplateValues): string {
	return body.replace(PLACEHOLDER, (match, key: string) => {
		if ((TEMPLATE_PLACEHOLDERS as readonly string[]).includes(key)) {
			const value = values[key as TemplatePlaceholder];
			return value ?? match;
		}
		return match;
	});
}

export function templatePlaceholders(body: string): TemplatePlaceholder[] {
	const found = new Set<TemplatePlaceholder>();
	for (const match of body.matchAll(PLACEHOLDER)) {
		const key = match[1] ?? '';
		if ((TEMPLATE_PLACEHOLDERS as readonly string[]).includes(key))
			found.add(key as TemplatePlaceholder);
	}
	return [...found];
}

/**
 * German default texts (de-CH, no ß) seeded for every new organisation.
 * The reminder texts are carried over verbatim from the old app.
 */
export const DEFAULT_TEMPLATES_DE: Record<TextTemplateKind, string> = {
	intro: 'Vielen Dank für Ihr Interesse. Gerne unterbreiten wir Ihnen folgendes Angebot.',
	terms: 'Zahlbar innert {{document.due_date}} ohne Abzug.',
	reminder_1:
		'Wir erlauben uns, Sie höflich daran zu erinnern, dass die oben genannte Rechnung noch nicht beglichen wurde. Wir bitten Sie, die Zahlung innerhalb der angegebenen Frist vorzunehmen.',
	reminder_2:
		'Trotz unserer Zahlungserinnerung ist der Rechnungsbetrag noch nicht bei uns eingegangen. Wir bitten Sie dringend, die Zahlung umgehend vorzunehmen, um weitere Massnahmen zu vermeiden.',
	reminder_3:
		'Da wir trotz mehrfacher Mahnungen keine Zahlung erhalten haben, sehen wir uns gezwungen, Ihnen diese letzte Mahnung zu senden. Bei Nichtbegleichung innerhalb der Frist behalten wir uns rechtliche Schritte vor.',
	email_document:
		'Guten Tag {{client.name}}\n\nIm Anhang finden Sie das Dokument {{document.number}} über {{document.total}}.\n\nFreundliche Grüsse',
	email_reminder:
		'Guten Tag {{client.name}}\n\nIm Anhang finden Sie die Zahlungserinnerung zur Rechnung {{document.number}}. Der offene Betrag beläuft sich auf {{document.total}}.\n\nFreundliche Grüsse',
	email_receipt:
		'Guten Tag {{client.name}}\n\nVielen Dank für Ihre Zahlung. Im Anhang finden Sie die Quittung zur Rechnung {{document.number}}.\n\nFreundliche Grüsse'
};
