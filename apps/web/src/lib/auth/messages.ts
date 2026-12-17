/** German texts and input checks of the sign-in and registration pages. */
type AuthFailure = { code?: string | undefined };

export function callbackUrl(origin: string, next: string): string {
	const base = `${origin}/auth/callback`;
	// Supabase matches redirect URLs against its allow-list; a query string only when needed.
	return next && next !== '/' ? `${base}?next=${encodeURIComponent(next)}` : base;
}

export function authHref(path: string, next: string): string {
	return next && next !== '/' ? `${path}?next=${encodeURIComponent(next)}` : path;
}

const RATE_LIMITED = 'Zu viele Versuche. Bitte warte einen Moment und versuche es nochmals.';

export function passwordErrorMessage(error: AuthFailure): string {
	switch (error.code) {
		case 'invalid_credentials':
			return 'E-Mail-Adresse oder Passwort stimmen nicht.';
		case 'email_not_confirmed':
			return 'Bitte bestätige zuerst deine E-Mail-Adresse über den Link in unserer Nachricht.';
		case 'over_request_rate_limit':
			return RATE_LIMITED;
		default:
			return 'Die Anmeldung hat nicht geklappt. Bitte versuche es nochmals.';
	}
}

/**
 * With closed registration Supabase refuses a link for an unknown address. Saying so would
 * reveal who has an account, so the page answers the same way in both cases.
 */
export function isUnknownAddress(error: AuthFailure): boolean {
	return error.code === 'otp_disabled' || error.code === 'signup_disabled';
}

export function linkErrorMessage(error: AuthFailure): string {
	return error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit'
		? RATE_LIMITED
		: 'Der Link konnte nicht gesendet werden. Bitte prüfe die E-Mail-Adresse.';
}

export function signUpErrorMessage(error: AuthFailure): string {
	switch (error.code) {
		case 'weak_password':
			return 'Dieses Passwort ist zu schwach. Bitte wähle ein längeres.';
		case 'signup_disabled':
		case 'email_provider_disabled':
			return 'Neue Registrierungen sind hier nicht möglich.';
		case 'over_request_rate_limit':
		case 'over_email_send_rate_limit':
			return RATE_LIMITED;
		case 'email_address_invalid':
			return 'Bitte prüfe die E-Mail-Adresse.';
		case 'user_already_exists':
		case 'email_exists':
			return 'Mit dieser E-Mail-Adresse geht es so nicht weiter. Hast du schon ein Konto? Dann melde dich an.';
		default:
			return 'Die Registrierung hat nicht geklappt. Bitte versuche es nochmals.';
	}
}

/** Configuration or network failures must show on the page, not only in the console. */
export function describeFailure(e: unknown): string {
	return e instanceof Error && e.message.includes('nicht konfiguriert')
		? 'Die Anmeldung ist auf diesem Server nicht konfiguriert.'
		: 'Die Anmeldung ist gerade nicht möglich. Bitte später nochmals versuchen.';
}

export const MIN_PASSWORD_LENGTH = 8;

export function validateRegistration(input: {
	email: string;
	password: string;
	confirm: string;
}): Record<string, string> {
	const errors: Record<string, string> = {};
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim()))
		errors['email'] = 'Bitte eine gültige E-Mail-Adresse eingeben.';
	if (input.password.length < MIN_PASSWORD_LENGTH)
		errors['password'] = `Bitte mindestens ${MIN_PASSWORD_LENGTH} Zeichen eingeben.`;
	if (input.confirm !== input.password) errors['confirm'] = 'Die Passwörter stimmen nicht überein.';
	return errors;
}
