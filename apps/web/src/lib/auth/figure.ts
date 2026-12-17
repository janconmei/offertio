/**
 * What the figure beside the sign-in form does and says (AuthFrame.svelte). Pure, so it can
 * be tested without a browser.
 */
import { MIN_PASSWORD_LENGTH } from './messages';

export type AuthMode = 'login' | 'register';
export type AuthField = 'email' | 'password' | 'confirm';

export interface FigureState {
	mode: AuthMode;
	/** The field the cursor is in. */
	field: AuthField | null;
	email: string;
	/** Only the length ever leaves the password field. */
	passwordLength: number;
	sending: boolean;
	sent: boolean;
	failed: boolean;
	/** "Guten Morgen", "Guten Tag" or "Guten Abend" (greetingFor). */
	greeting: string;
}

export type FigurePose = 'idle' | 'watch' | 'away' | 'wait' | 'happy' | 'oops';

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

/** The figure never watches a password being typed. */
export function figurePose(state: FigureState): FigurePose {
	if (state.sent) return 'happy';
	if (state.sending) return 'wait';
	if (state.failed) return 'oops';
	if (state.field === 'password' || state.field === 'confirm') return 'away';
	if (state.field === 'email') return 'watch';
	return 'idle';
}

/** One short line in the speech bubble. */
export function figureLine(state: FigureState): string {
	const register = state.mode === 'register';
	if (state.sent)
		return register
			? 'Post für dich. Bestätige kurz den Link.'
			: 'Ist unterwegs. Schau in dein Postfach.';
	if (state.sending) return 'Moment …';
	if (state.failed) return 'Hm. Das hat nicht geklappt.';
	if (state.field === 'confirm') return 'Und nochmals, zur Sicherheit.';
	if (state.field === 'password') {
		if (!register) return 'Ich schau weg.';
		const missing = MIN_PASSWORD_LENGTH - state.passwordLength;
		if (state.passwordLength === 0)
			return `Ich schau weg. Mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`;
		return missing > 0 ? `Noch ${missing}.` : 'Das reicht. Ich habe nichts gesehen.';
	}
	if (state.field === 'email') {
		if (state.email.trim() === '')
			return register ? 'Mit welcher Adresse startest du?' : 'Wie lautet deine E-Mail?';
		return looksLikeEmail(state.email) ? 'Sieht gut aus.' : 'Ich lese mit …';
	}
	return register
		? `${state.greeting}. Neu hier? Freut mich.`
		: `${state.greeting}. Schön, bist du da.`;
}

/** What the figure says when it is clicked, one after the other. */
export const POKE_LINES = [
	'Hoi.',
	'Das kitzelt.',
	'Ich bin nur ein Blatt Papier.',
	'Genug gespielt. Die Rechnungen warten.'
] as const;
