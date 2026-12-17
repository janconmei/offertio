/**
 * Appearance: "light" and "dark" are opaque token sets; "glass" is the third
 * look (wallpaper, translucent materials, dark text-on-glass). Stored per browser;
 * app.html applies the stored value before the first paint to avoid a flash.
 */
export const APPEARANCES = ['light', 'dark', 'glass'] as const;
export type Appearance = (typeof APPEARANCES)[number];
export const APPEARANCE_KEY = 'offertio-appearance';

export const APPEARANCE_LABELS: Record<Appearance, string> = {
	light: 'Hell',
	dark: 'Dunkel',
	glass: 'Glas'
};

function systemDefault(): Appearance {
	if (typeof window === 'undefined') return 'light';
	return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStored(): Appearance | null {
	try {
		const raw = localStorage.getItem(APPEARANCE_KEY);
		return APPEARANCES.includes(raw as Appearance) ? (raw as Appearance) : null;
	} catch {
		return null;
	}
}

function fromDocument(): Appearance {
	if (typeof document === 'undefined') return 'light';
	const value = document.documentElement.dataset['theme'];
	return APPEARANCES.includes(value as Appearance) ? (value as Appearance) : 'light';
}

/** Module state; on the server it stays 'light' and is never written. In the browser it starts from what app.html applied. */
export const theme = $state<{ appearance: Appearance }>({ appearance: fromDocument() });

export function applyAppearance(value: Appearance): void {
	theme.appearance = value;
	if (typeof document === 'undefined') return;
	const root = document.documentElement;
	root.classList.toggle('dark', value !== 'light');
	root.dataset['theme'] = value;
	root.style.colorScheme = value === 'light' ? 'light' : 'dark';
}

/** Called once in the app layout; mirrors what the inline script in app.html already did. */
export function initAppearance(): void {
	applyAppearance(readStored() ?? systemDefault());
	// Without a stored choice, follow the operating system when it switches.
	const media = window.matchMedia('(prefers-color-scheme: dark)');
	media.addEventListener('change', () => {
		if (readStored() === null) applyAppearance(systemDefault());
	});
}

export function setAppearance(value: Appearance): void {
	applyAppearance(value);
	try {
		localStorage.setItem(APPEARANCE_KEY, value);
	} catch {
		// private mode: the choice lasts for this page view only
	}
}

export function nextAppearance(current: Appearance): Appearance {
	return APPEARANCES[(APPEARANCES.indexOf(current) + 1) % APPEARANCES.length]!;
}
