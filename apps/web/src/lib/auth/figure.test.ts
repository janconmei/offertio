import { describe, expect, it } from 'vitest';
import { figureLine, figurePose, type FigureState } from './figure';

const state = (over: Partial<FigureState> = {}): FigureState => ({
	mode: 'login',
	field: null,
	email: '',
	passwordLength: 0,
	sending: false,
	sent: false,
	failed: false,
	greeting: 'Guten Morgen',
	...over
});

describe('figurePose', () => {
	it('looks away from both password fields', () => {
		expect(figurePose(state({ field: 'password' }))).toBe('away');
		expect(figurePose(state({ field: 'confirm' }))).toBe('away');
	});
	it('watches the address being typed and rests otherwise', () => {
		expect(figurePose(state({ field: 'email' }))).toBe('watch');
		expect(figurePose(state())).toBe('idle');
	});
	it('puts the outcome before the field', () => {
		expect(figurePose(state({ field: 'password', sending: true }))).toBe('wait');
		expect(figurePose(state({ field: 'email', failed: true }))).toBe('oops');
		expect(figurePose(state({ failed: true, sent: true }))).toBe('happy');
	});
});

describe('figureLine', () => {
	it('greets by the time of day', () => {
		expect(figureLine(state())).toBe('Guten Morgen. Schön, bist du da.');
		expect(figureLine(state({ mode: 'register', greeting: 'Guten Abend' }))).toBe(
			'Guten Abend. Neu hier? Freut mich.'
		);
	});
	it('follows the address', () => {
		expect(figureLine(state({ field: 'email' }))).toBe('Wie lautet deine E-Mail?');
		expect(figureLine(state({ field: 'email', email: 'lea@stu' }))).toBe('Ich lese mit …');
		expect(figureLine(state({ field: 'email', email: 'lea@example.ch' }))).toBe('Sieht gut aus.');
	});
	it('counts the missing characters of a new password, never the password', () => {
		const typing = (passwordLength: number) =>
			figureLine(state({ mode: 'register', field: 'password', passwordLength }));
		expect(typing(0)).toBe('Ich schau weg. Mindestens 8 Zeichen.');
		expect(typing(5)).toBe('Noch 3.');
		expect(typing(8)).toBe('Das reicht. Ich habe nichts gesehen.');
		expect(figureLine(state({ field: 'password', passwordLength: 3 }))).toBe('Ich schau weg.');
	});
	it('says where the link went', () => {
		expect(figureLine(state({ sent: true }))).toBe('Ist unterwegs. Schau in dein Postfach.');
		expect(figureLine(state({ mode: 'register', sent: true }))).toBe(
			'Post für dich. Bestätige kurz den Link.'
		);
	});
});
