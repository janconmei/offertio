import { describe, expect, it } from 'vitest';
import { withoutQuery } from './usage-stats';

describe('withoutQuery', () => {
	it('drops filters and search terms from the page address', () => {
		expect(
			withoutQuery({ type: 'pageview', url: 'https://rechnungen.example.ch/kunden?tag=Stammkunde' })
		).toEqual({ type: 'pageview', url: 'https://rechnungen.example.ch/kunden' });
	});

	it('drops the fragment as well', () => {
		expect(
			withoutQuery({ type: 'pageview', url: 'https://rechnungen.example.ch/hilfe#faq' }).url
		).toBe('https://rechnungen.example.ch/hilfe');
		expect(withoutQuery({ type: 'event', url: '/zeit?q=Muster#top' }).url).toBe('/zeit');
	});

	it('leaves an address without query untouched', () => {
		const event = {
			type: 'pageview' as const,
			url: 'https://rechnungen.example.ch/dokumente/0190'
		};
		expect(withoutQuery(event)).toEqual(event);
	});
});
