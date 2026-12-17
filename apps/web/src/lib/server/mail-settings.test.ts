import { describe, expect, it } from 'vitest';
import { mailSettings } from './mail-settings';

const FROM = 'Offertio <noreply@example.ch>';

describe('mailSettings', () => {
	it('is null without a provider, so the core refuses to send with a clear message', () => {
		expect(mailSettings({})).toBeNull();
		expect(mailSettings({ SMTP_HOST: '', RESEND_API_KEY: '' })).toBeNull();
	});

	it('uses Resend when its key is set', () => {
		expect(mailSettings({ RESEND_API_KEY: 're_x', MAIL_FROM: FROM })).toEqual({
			kind: 'resend',
			apiKey: 're_x',
			from: FROM
		});
	});

	it('uses SMTP with port 587 unless told otherwise', () => {
		expect(
			mailSettings({
				SMTP_HOST: 'mail.example.ch',
				SMTP_USER: 'u',
				SMTP_PASSWORD: 'p',
				MAIL_FROM: FROM
			})
		).toEqual({
			kind: 'smtp',
			host: 'mail.example.ch',
			port: 587,
			user: 'u',
			password: 'p',
			from: FROM,
			allowPlaintext: false
		});
		expect(
			mailSettings({
				SMTP_HOST: 'mailpit',
				SMTP_PORT: '1025',
				SMTP_PLAINTEXT: 'on',
				MAIL_FROM: FROM
			})
		).toMatchObject({ port: 1025, allowPlaintext: true });
	});

	it('says what is missing instead of staying silent', () => {
		expect(() => mailSettings({ SMTP_HOST: 'mail.example.ch' })).toThrow(/MAIL_FROM/);
		expect(() =>
			mailSettings({ SMTP_HOST: 'mail.example.ch', SMTP_PORT: 'abc', MAIL_FROM: FROM })
		).toThrow(/SMTP_PORT/);
	});

	it('keeps running with a Resend key alone, as before', () => {
		expect(mailSettings({ RESEND_API_KEY: 're_x' })).toBeNull();
	});
});
