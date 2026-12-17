import { describe, expect, it } from 'vitest';
import { authCookieName } from './cookie-name';

describe('authCookieName', () => {
	it('is the name supabase-js derives itself, so existing sessions survive', () => {
		expect(authCookieName('https://abcdefgh.supabase.co')).toBe('sb-abcdefgh-auth-token');
	});

	it('depends on the public address only, which browser and server both know', () => {
		expect(authCookieName('http://localhost:3000')).toBe('sb-localhost-auth-token');
		expect(authCookieName('https://rechnungen.example.ch')).toBe('sb-rechnungen-auth-token');
	});
});
