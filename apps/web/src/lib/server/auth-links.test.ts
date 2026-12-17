import { describe, expect, it } from 'vitest';
import { callbackFailure, emailLinkType } from './auth-links';

describe('emailLinkType', () => {
	it('knows the kinds of links our mails contain', () => {
		expect(emailLinkType('invite')).toBe('invite');
		expect(emailLinkType('magiclink')).toBe('magiclink');
		expect(emailLinkType('email')).toBe('email');
	});

	it('refuses everything else', () => {
		expect(emailLinkType('sms')).toBeNull();
		expect(emailLinkType('')).toBeNull();
		expect(emailLinkType(null)).toBeNull();
	});
});

describe('callbackFailure', () => {
	it('tells a closed registration from a dead link', () => {
		expect(
			callbackFailure(new URLSearchParams('error=access_denied&error_code=signup_disabled'))
		).toBe('closed');
		expect(callbackFailure(new URLSearchParams('error=access_denied&error_code=otp_expired'))).toBe(
			'link'
		);
		expect(callbackFailure(new URLSearchParams())).toBe('link');
	});
});
