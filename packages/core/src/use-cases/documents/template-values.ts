import { renderTemplate } from '../../crosscutting/text-template';
import type { Document } from '../../documents/document';
import { formatChf } from '../../shared/money';
import { DOCUMENT_TYPE_LABELS_DE } from '../shared';

type TemplateValues = Parameters<typeof renderTemplate>[1];

function swissDate(iso: string): string {
	const [y, m, d] = iso.split('-');
	return `${d}.${m}.${y}`;
}

/** What the placeholders of e-mail and reminder templates stand for on this document. */
export function documentTemplateValues(document: Document): TemplateValues {
	return {
		'client.name': document.clientSnapshot?.name ?? '',
		'document.type': DOCUMENT_TYPE_LABELS_DE[document.type],
		'document.number': document.number ?? '',
		'document.total': formatChf(document.total),
		'document.due_date': document.type === 'invoice' ? swissDate(document.dueDate) : ''
	};
}
