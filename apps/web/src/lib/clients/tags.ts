import type { BadgeVariant } from '$lib/components/ui/badge';

/** Badge variants carry readable ink in all three appearances, so tags need no colours of their own. */
export const TAG_VARIANTS = [
	'info',
	'success',
	'warning',
	'outline',
	'secondary'
] as const satisfies readonly BadgeVariant[];

/** Same hash as the old app, so a tag stays stable and is independent of who sees it. */
function hash(text: string): number {
	let value = 0;
	for (let i = 0; i < text.length; i++) value = ((value << 5) - value + text.charCodeAt(i)) | 0;
	return Math.abs(value);
}

export function tagVariant(tag: string): (typeof TAG_VARIANTS)[number] {
	return TAG_VARIANTS[hash(tag.toLowerCase()) % TAG_VARIANTS.length]!;
}

/** Adds what the user typed (one or several, comma separated) without duplicates. */
export function addTags(current: readonly string[], input: string): string[] {
	const added = input
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);
	return [...new Set([...current, ...added])];
}
