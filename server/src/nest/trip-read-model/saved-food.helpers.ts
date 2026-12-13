import { speakable } from './day-plan.helpers';

/** What the travellers want: a meal, a bakery, or coffee. */
export type FoodKind = 'meal' | 'bakery' | 'coffee';

/** The trip place categories each kind is drawn from, by category name. */
const KIND_CATEGORIES: Record<FoodKind, readonly string[]> = {
  meal: ['restaurant', 'bar/cafe'],
  bakery: ['restaurant', 'bar/cafe'],
  coffee: ['bar/cafe'],
};

/** Words that make a food place a bakery, in its name or notes. */
const BAKERY_WORDS =
  /\b(bakery|bakeries|bakehouse|baker\b|bakers|bake\b|patisserie|pâtisserie|boulangerie|bäckerei|backerei|konditorei|viennoiserie|pastry|pastries|croissants?|beigels?|bagels?|doughnuts?|donuts?|cinnamon buns?|bun shop)/iu;

/** An average walking pace, metres a minute, and how much longer streets run than a straight line. */
const WALK_M_PER_MIN = 80;
const STREET_FACTOR = 1.3;

/** How many places one answer holds at most, and how long the reason and hours may run. */
export const SAVED_FOOD_LIMIT = 5;
const WHY_MAX = 220;
const HOURS_MAX = 140;

export interface SavedPlaceRow {
  name: string;
  lat: number | null;
  lng: number | null;
  address: string | null;
  description: string | null;
  notes: string | null;
  category_name: string | null;
}

/** Straight-line distance in metres. */
export function metresBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const HUNDREDS = ['', '', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

function feet(m: number): string {
  const h = Math.max(1, Math.round((m * 3.281) / 100));
  if (h >= 10) return 'a thousand feet';
  return h === 1 ? 'a hundred feet' : `${HUNDREDS[h]} hundred feet`;
}

/** A distance as a guide says it: feet when close, otherwise a rough walk in minutes. */
export function spokenWalk(straightMetres: number): string {
  if (straightMetres < 150) return `about ${feet(straightMetres)} away`;
  const min = Math.max(1, Math.round((straightMetres * STREET_FACTOR) / WALK_M_PER_MIN));
  return `roughly ${min} minute${min === 1 ? '' : 's'}' walk`;
}

/** Whether a trip place counts as this kind of food place. */
export function isKind(place: SavedPlaceRow, kind: FoodKind): boolean {
  const category = (place.category_name ?? '').trim().toLowerCase();
  if (!KIND_CATEGORIES[kind].includes(category)) return false;
  if (kind !== 'bakery') return true;
  return BAKERY_WORDS.test(`${place.name}\n${place.description ?? ''}\n${place.notes ?? ''}`);
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
  return (stop > max / 2 ? cut.slice(0, stop + 1) : `${cut.replace(/\s+\S*$/, '')}…`).trim();
}

/** Lines of structured notes that are bookkeeping, never a reason to go. */
const BOOKKEEPING =
  /^(leg|kind|address|website|phone|location|source notes?|regular hours|dates\/hours|hours|on tour)\b[^:]*:/i;

/** The lines a guide may read from a place's description and notes, bookkeeping left out. */
function readableLines(place: SavedPlaceRow): string[] {
  const out: string[] = [];
  for (const block of [place.description, place.notes]) {
    for (const raw of (block ?? '').split(/\n+/)) {
      const line = raw.trim();
      if (line === '' || BOOKKEEPING.test(line)) continue;
      const said = speakable(line.replace(/^notes:\s*/i, ''));
      if (said) out.push(said);
    }
  }
  return out;
}

/** Why the travellers saved the place, in a sentence or two. */
export function whyOf(place: SavedPlaceRow): string | null {
  const lines = readableLines(place);
  if (lines.length === 0) return null;
  const seen = new Set<string>();
  const unique = lines.filter((l) => (seen.has(l) ? false : (seen.add(l), true)));
  // Hours go in their own field; the reason is what is left.
  const why = unique
    .join(' ')
    .replace(/\bhours:\s[^.()]*(\([^)]*\))?[^.]*\.?\s*/gi, '')
    .trim();
  return why ? clip(why, WHY_MAX) : null;
}

/** The opening hours the notes give, if they give any. */
export function hoursOf(place: SavedPlaceRow): string | null {
  const text = `${place.notes ?? ''}\n${place.description ?? ''}`;
  const labelled = /(?:^|\n)\s*(?:dates\/hours[^:]*|regular hours[^:]*|hours[^:]*):\s*([^\n]+)/i.exec(text);
  const inline = /\bhours:\s*([^\n.]+(?:\.\d[^\n.]*)?)/i.exec(text);
  const found = (labelled?.[1] ?? inline?.[1])?.trim();
  return found ? clip(found, HOURS_MAX) : null;
}

/**
 * The saved food places of the given kind within the radius, nearest first,
 * each as a guide reads it aloud: its name, how far, its street address, why
 * it was saved and the hours its notes give. Places with no position are left out.
 */
export function nearestSaved(
  rows: readonly (SavedPlaceRow & { trip: string })[],
  at: { lat: number; lng: number },
  kind: FoodKind,
  radiusM: number,
) {
  const seen = new Set<string>();
  return rows
    .filter((p) => p.lat != null && p.lng != null && isKind(p, kind))
    .map((p) => ({ p, m: metresBetween(at.lat, at.lng, p.lat as number, p.lng as number) }))
    .filter(({ m }) => m <= radiusM)
    .sort((a, b) => a.m - b.m)
    .filter(({ p }) => {
      // The same place saved on two trips is said once.
      const key = p.name.trim().toLowerCase();
      return seen.has(key) ? false : (seen.add(key), true);
    })
    .slice(0, SAVED_FOOD_LIMIT)
    .map(({ p, m }) => {
      const why = whyOf(p);
      const hours = hoursOf(p);
      return {
        name: p.name,
        category: p.category_name,
        distance: spokenWalk(m),
        distance_m: Math.round(m),
        ...(p.address ? { address: p.address } : {}),
        ...(why ? { why } : {}),
        ...(hours ? { hours_in_notes: hours } : {}),
      };
    });
}
