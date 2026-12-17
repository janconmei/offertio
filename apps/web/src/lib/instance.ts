/** The part of the instance settings (see $lib/server/instance) that pages show. */
export interface LegalLink {
	kind: 'terms' | 'privacy' | 'imprint';
	href: string;
	label: string;
}

export interface InstanceView {
	registrationOpen: boolean;
	googleLogin: boolean;
	loginLink: boolean;
	analytics: boolean;
	supportEmail: string | null;
	legalLinks: LegalLink[];
}

/** The user help covers every instance alike, so it lives in one place. */
export const DOCS_URL = 'https://docs.offertio.ch';
