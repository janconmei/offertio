import { describe, expect, it } from 'vitest';
import {
	authHref,
	callbackUrl,
	describeFailure,
	isUnknownAddress,
	linkErrorMessage,
	passwordErrorMessage,
	signUpErrorMessage,
	validateRegistration
} from './messages';

describe('callbackUrl', () => {
	it('adds next only when it leads somewhere else', () => {
		expect(callbackUrl('https://a.ch', '/')).toBe('https://a.ch/auth/callback');
		expect(callbackUrl('https://a.ch', '/kunden?x=1')).toBe(
			'https://a.ch/auth/callback?next=%2Fkunden%3Fx%3D1'
		);
	});
});

describe('authHref', () => {
	it('carries next between the login and the registration', () => {
		expect(authHref('/auth/registrieren', '/')).toBe('/auth/registrieren');
		expect(authHref('/auth/login', '/zeit')).toBe('/auth/login?next=%2Fzeit');
	});
});

describe('passwordErrorMessage', () => {
	it('does not reveal whether the address exists', () => {
		expect(passwordErrorMessage({ code: 'invalid_credentials' })).toBe(
			'E-Mail-Adresse oder Passwort stimmen nicht.'
		);
	});

	it('explains an unconfirmed address and rate limits', () => {
		expect(passwordErrorMessage({ code: 'email_not_confirmed' })).toContain('bestätige');
		expect(passwordErrorMessage({ code: 'over_request_rate_limit' })).toContain('Versuche');
	});

	it('falls back to a generic text', () => {
		expect(passwordErrorMessage({ code: 'something_new' })).toBe(
			'Die Anmeldung hat nicht geklappt. Bitte versuche es nochmals.'
		);
	});
});

describe('sign-in links on an instance without registration', () => {
	it('recognises the refusal for an unknown address', () => {
		expect(isUnknownAddress({ code: 'otp_disabled' })).toBe(true);
		expect(isUnknownAddress({ code: 'signup_disabled' })).toBe(true);
		expect(isUnknownAddress({ code: 'over_email_send_rate_limit' })).toBe(false);
	});

	it('names a rate limit instead of blaming the address', () => {
		expect(linkErrorMessage({ code: 'over_email_send_rate_limit' })).toContain('warte');
		expect(linkErrorMessage({})).toContain('E-Mail-Adresse');
	});
});

describe('signUpErrorMessage', () => {
	it('names weak passwords and disabled sign-ups', () => {
		expect(signUpErrorMessage({ code: 'weak_password' })).toContain('Passwort');
		expect(signUpErrorMessage({ code: 'signup_disabled' })).toContain('nicht möglich');
	});

	it('treats a known address like the login does, without saying so', () => {
		expect(signUpErrorMessage({ code: 'user_already_exists' })).toBe(
			'Mit dieser E-Mail-Adresse geht es so nicht weiter. Hast du schon ein Konto? Dann melde dich an.'
		);
	});
});

describe('describeFailure', () => {
	it('tells a missing configuration from a network problem', () => {
		expect(describeFailure(new Error('Supabase ist nicht konfiguriert (X).'))).toContain(
			'nicht konfiguriert'
		);
		expect(describeFailure(new Error('fetch failed'))).toContain('später');
	});
});

describe('validateRegistration', () => {
	const valid = { email: 'a@b.ch', password: 'langgenug', confirm: 'langgenug' };

	it('accepts a complete form', () => {
		expect(validateRegistration(valid)).toEqual({});
	});

	it('checks the address', () => {
		expect(validateRegistration({ ...valid, email: 'kein-at' })['email']).toBeDefined();
		expect(validateRegistration({ ...valid, email: '  ' })['email']).toBeDefined();
	});

	it('wants at least eight characters', () => {
		const result = validateRegistration({ ...valid, password: 'kurz', confirm: 'kurz' });
		expect(result['password']).toContain('8');
	});

	it('wants both passwords to match', () => {
		expect(validateRegistration({ ...valid, confirm: 'anders123' })['confirm']).toBeDefined();
	});
});
