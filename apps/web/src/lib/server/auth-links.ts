import type { EmailOtpType } from '@supabase/supabase-js';

const LINK_TYPES = [
	'invite',
	'magiclink',
	'signup',
	'recovery',
	'email_change',
	'email'
] as const satisfies readonly EmailOtpType[];

export function emailLinkType(value: string | null): EmailOtpType | null {
	return LINK_TYPES.find((type) => type === value) ?? null;
}

/** Why Supabase sent the user back without a session; the login page has a text for each. */
export function callbackFailure(params: URLSearchParams): 'closed' | 'link' {
	return params.get('error_code') === 'signup_disabled' ? 'closed' : 'link';
}
