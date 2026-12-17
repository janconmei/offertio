import { DEFAULT_TEMPLATES_DE, type TextTemplateKind } from '../crosscutting/text-template';

/**
 * What the setup wizard prefills into the texts step (de-CH), for the kinds it offers.
 * Unlike the seeded defaults these read well on both offers and invoices.
 */
export const SETUP_TEXT_KINDS = [
	'intro',
	'terms',
	'email_document'
] as const satisfies readonly TextTemplateKind[];

export const SETUP_TEXT_SUGGESTIONS_DE: Record<(typeof SETUP_TEXT_KINDS)[number], string> = {
	intro: 'Vielen Dank für Ihr Vertrauen. Gerne fassen wir die Leistungen für Sie zusammen.',
	terms:
		'Zahlbar innert der angegebenen Frist ohne Abzug. Vielen Dank für Ihre pünktliche Zahlung.',
	email_document: DEFAULT_TEMPLATES_DE.email_document
};
