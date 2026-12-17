export const SECTION_IDS = ['revenue', 'expenses', 'time', 'clients', 'pipeline', 'items'] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export interface SectionPrefs {
	order: SectionId[];
	collapsed: SectionId[];
}

export const DEFAULT_PREFS: SectionPrefs = { order: [...SECTION_IDS], collapsed: [] };

const SECTIONS_KEY = 'offertio-analytics-sections';

const isSection = (value: unknown): value is SectionId => SECTION_IDS.includes(value as SectionId);

/** Whatever is stored, the result names every current section exactly once. */
export function parsePrefs(raw: string | null): SectionPrefs {
	if (!raw) return DEFAULT_PREFS;
	try {
		const parsed = JSON.parse(raw) as { order?: unknown; collapsed?: unknown };
		const known = (list: unknown) => (Array.isArray(list) ? list.filter(isSection) : []);
		const order = [...new Set(known(parsed.order))];
		return {
			order: [...order, ...SECTION_IDS.filter((id) => !order.includes(id))],
			collapsed: [...new Set(known(parsed.collapsed))]
		};
	} catch {
		return DEFAULT_PREFS;
	}
}

export function moveSection(order: SectionId[], id: SectionId, delta: -1 | 1): SectionId[] {
	const from = order.indexOf(id);
	const to = from + delta;
	if (from < 0 || to < 0 || to >= order.length) return order;
	const next = [...order];
	next.splice(from, 1);
	next.splice(to, 0, id);
	return next;
}

export function toggleCollapsed(prefs: SectionPrefs, id: SectionId): SectionPrefs {
	return {
		...prefs,
		collapsed: prefs.collapsed.includes(id)
			? prefs.collapsed.filter((c) => c !== id)
			: [...prefs.collapsed, id]
	};
}

type PrefStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Per browser: the old app kept this on the settings row, v2 has no column for it. */
export function createSectionStore(storage: () => PrefStorage) {
	return {
		read(): SectionPrefs {
			try {
				return parsePrefs(storage().getItem(SECTIONS_KEY));
			} catch {
				return DEFAULT_PREFS;
			}
		},
		write(prefs: SectionPrefs): void {
			try {
				storage().setItem(SECTIONS_KEY, JSON.stringify(prefs));
			} catch {
				// Private mode: the layout lasts for this page view only.
			}
		}
	};
}
