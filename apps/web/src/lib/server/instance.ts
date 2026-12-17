import type { InstanceView, LegalLink } from '$lib/instance';

/**
 * What differs between two installations of Offertio, read from the environment. The
 * defaults fit a fresh instance run by anyone: no links to another operator's terms, no
 * statistics, no Google button that leads nowhere, and the daily run switched on.
 */
export interface InstanceConfig {
	/** `closed` hides the registration. Supabase Auth must refuse sign-ups as well. */
	registration: 'open' | 'closed';
	googleLogin: boolean;
	/** Sign-in by e-mailed link; pointless on an instance whose Supabase Auth cannot send mail. */
	loginLink: boolean;
	/** The daily run: recurring expenses and expiring offers. */
	sweep: boolean;
	/** Vercel Web Analytics. */
	analytics: boolean;
	supportEmail: string | null;
	legalLinks: LegalLink[];
}

type Env = Record<string, string | undefined>;

const text = (env: Env, key: string): string | null => env[key]?.trim() || null;

/** A typo must never silently fall back to the default, least of all for the registration. */
function choice<T extends string>(env: Env, key: string, allowed: readonly T[], fallback: T): T {
	const value = text(env, key);
	if (value === null) return fallback;
	const match = allowed.find((option) => option === value.toLowerCase());
	if (!match) throw new Error(`${key} must be one of: ${allowed.join(', ')} (got "${value}")`);
	return match;
}

const flag = (env: Env, key: string, fallback: boolean): boolean =>
	choice(env, key, ['on', 'off'], fallback ? 'on' : 'off') === 'on';

function webAddress(env: Env, key: string): string | null {
	const value = text(env, key);
	if (value === null) return null;
	if (!/^https?:\/\//.test(value) || !URL.canParse(value))
		throw new Error(`${key} must be a web address starting with https:// (got "${value}")`);
	return value;
}

export function readInstanceConfig(env: Env): InstanceConfig {
	const links: (LegalLink | null)[] = (
		[
			['terms', 'OFFERTIO_TERMS_URL', 'Nutzungsbedingungen'],
			['privacy', 'OFFERTIO_PRIVACY_URL', 'Datenschutz'],
			['imprint', 'OFFERTIO_IMPRINT_URL', 'Impressum']
		] as const
	).map(([kind, key, label]) => {
		const href = webAddress(env, key);
		return href ? { kind, href, label } : null;
	});
	// Previews on Vercel and development servers may run against the production database and
	// must not change it on their own, so there the sweep needs an explicit "on".
	const shared = env['VERCEL_ENV'] === 'preview' || env['NODE_ENV'] === 'development';
	// "auto" is for the Docker setup, where Auth and the app share one SMTP server.
	const link = choice(env, 'OFFERTIO_LOGIN_LINK', ['on', 'off', 'auto'], 'on');
	return {
		registration: choice(env, 'OFFERTIO_REGISTRATION', ['open', 'closed'], 'open'),
		googleLogin: flag(env, 'OFFERTIO_GOOGLE_LOGIN', false),
		loginLink: link === 'auto' ? text(env, 'SMTP_HOST') !== null : link === 'on',
		sweep: flag(env, 'OFFERTIO_SWEEP', !shared),
		analytics: flag(env, 'OFFERTIO_ANALYTICS', false),
		supportEmail: text(env, 'OFFERTIO_SUPPORT_EMAIL'),
		legalLinks: links.filter((link) => link !== null)
	};
}

export function instanceView(config: InstanceConfig): InstanceView {
	return {
		registrationOpen: config.registration === 'open',
		googleLogin: config.googleLogin,
		loginLink: config.loginLink,
		analytics: config.analytics,
		supportEmail: config.supportEmail,
		legalLinks: config.legalLinks
	};
}
