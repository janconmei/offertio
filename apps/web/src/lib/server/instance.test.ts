import { describe, expect, it } from 'vitest';
import { instanceView, readInstanceConfig } from './instance';

describe('readInstanceConfig', () => {
	it('defaults suit an instance of somebody else: nothing points at offertio.ch accounts', () => {
		const config = readInstanceConfig({});
		expect(config).toEqual({
			registration: 'open',
			googleLogin: false,
			loginLink: true,
			sweep: true,
			analytics: false,
			supportEmail: null,
			legalLinks: []
		});
	});

	it('reads every switch', () => {
		const config = readInstanceConfig({
			OFFERTIO_REGISTRATION: 'closed',
			OFFERTIO_GOOGLE_LOGIN: 'on',
			OFFERTIO_LOGIN_LINK: 'off',
			OFFERTIO_SWEEP: 'off',
			OFFERTIO_ANALYTICS: 'on',
			OFFERTIO_SUPPORT_EMAIL: 'hallo@example.ch',
			OFFERTIO_TERMS_URL: 'https://example.ch/agb',
			OFFERTIO_PRIVACY_URL: 'https://example.ch/datenschutz',
			OFFERTIO_IMPRINT_URL: 'https://example.ch/impressum'
		});
		expect(config).toEqual({
			registration: 'closed',
			googleLogin: true,
			loginLink: false,
			sweep: false,
			analytics: true,
			supportEmail: 'hallo@example.ch',
			legalLinks: [
				{ kind: 'terms', href: 'https://example.ch/agb', label: 'Nutzungsbedingungen' },
				{ kind: 'privacy', href: 'https://example.ch/datenschutz', label: 'Datenschutz' },
				{ kind: 'imprint', href: 'https://example.ch/impressum', label: 'Impressum' }
			]
		});
	});

	it('treats empty values as unset, as compose files pass them', () => {
		expect(readInstanceConfig({ OFFERTIO_REGISTRATION: '', OFFERTIO_TERMS_URL: ' ' })).toEqual(
			readInstanceConfig({})
		);
	});

	it('refuses a typo instead of opening the registration by accident', () => {
		expect(() => readInstanceConfig({ OFFERTIO_REGISTRATION: 'close' })).toThrow(
			/OFFERTIO_REGISTRATION/
		);
		expect(() => readInstanceConfig({ OFFERTIO_SWEEP: 'nope' })).toThrow(/OFFERTIO_SWEEP/);
	});

	it('offers the sign-in link only with a mail server when set to auto', () => {
		expect(readInstanceConfig({ OFFERTIO_LOGIN_LINK: 'auto' }).loginLink).toBe(false);
		expect(
			readInstanceConfig({ OFFERTIO_LOGIN_LINK: 'auto', SMTP_HOST: 'mail.example.ch' }).loginLink
		).toBe(true);
	});

	it('accepts only web addresses as legal links', () => {
		expect(() => readInstanceConfig({ OFFERTIO_TERMS_URL: 'javascript:alert(1)' })).toThrow(
			/OFFERTIO_TERMS_URL/
		);
		expect(() => readInstanceConfig({ OFFERTIO_IMPRINT_URL: 'example.ch' })).toThrow(
			/OFFERTIO_IMPRINT_URL/
		);
	});

	it('keeps the sweep off where a deployment may share another database', () => {
		// Vercel previews (staging) and development servers often run on production data.
		expect(readInstanceConfig({ VERCEL_ENV: 'preview' }).sweep).toBe(false);
		expect(readInstanceConfig({ NODE_ENV: 'development' }).sweep).toBe(false);
		expect(readInstanceConfig({ VERCEL_ENV: 'production' }).sweep).toBe(true);
		expect(readInstanceConfig({ VERCEL_ENV: 'preview', OFFERTIO_SWEEP: 'on' }).sweep).toBe(true);
	});
});

describe('instanceView', () => {
	it('hands the browser only what it shows', () => {
		expect(Object.keys(instanceView(readInstanceConfig({}))).sort()).toEqual([
			'analytics',
			'googleLogin',
			'legalLinks',
			'loginLink',
			'registrationOpen',
			'supportEmail'
		]);
	});
});
