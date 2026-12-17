import { describe, expect, it } from 'vitest';
import { documentTimeline } from './document-timeline';

const base = {
	createdAt: '2026-03-01T08:00:00Z',
	finalizedAt: null as string | null,
	sentAt: null as string | null
};

describe('documentTimeline()', () => {
	it('shows only the creation for a draft', () => {
		expect(documentTimeline({ ...base, type: 'offer', status: 'draft' })).toEqual([
			{ label: 'Erstellt', at: base.createdAt }
		]);
	});

	it('shows finalizing once, even though it also stamps sent', () => {
		const at = '2026-03-02T09:00:00Z';
		expect(
			documentTimeline({ ...base, type: 'invoice', status: 'sent', finalizedAt: at, sentAt: at })
		).toEqual([
			{ label: 'Erstellt', at: base.createdAt },
			{ label: 'Finalisiert', at }
		]);
	});

	it('names a later send separately', () => {
		const items = documentTimeline({
			...base,
			type: 'invoice',
			status: 'sent',
			finalizedAt: '2026-03-02T09:00:00Z',
			sentAt: '2026-03-03T09:00:00Z'
		});
		expect(items.map((i) => i.label)).toEqual(['Erstellt', 'Finalisiert', 'Gesendet']);
	});

	it('adds the answer to an offer', () => {
		const items = documentTimeline({
			...base,
			type: 'offer',
			status: 'accepted',
			finalizedAt: '2026-03-02T09:00:00Z',
			sentAt: '2026-03-02T09:00:00Z',
			acceptedAt: '2026-03-05T09:00:00Z',
			rejectedAt: null
		});
		expect(items.at(-1)).toEqual({ label: 'Angenommen', at: '2026-03-05T09:00:00Z' });
	});

	it('names the delivery, unless finalizing already said it', () => {
		const finalizedAt = '2026-03-02T09:00:00Z';
		const same = documentTimeline({
			...base,
			type: 'delivery_note',
			status: 'delivered',
			finalizedAt,
			deliveredAt: finalizedAt
		});
		expect(same.map((i) => i.label)).toEqual(['Erstellt', 'Finalisiert']);
		const later = documentTimeline({
			...base,
			type: 'delivery_note',
			status: 'delivered',
			finalizedAt,
			deliveredAt: '2026-03-04T09:00:00Z'
		});
		expect(later.map((i) => i.label)).toEqual(['Erstellt', 'Finalisiert', 'Ausgeliefert']);
	});
});
