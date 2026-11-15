import { areNameEquivalents } from '@/lib/names/nicknames';
import { matchWord } from '@/lib/names/variants';
import type { IndexedPerson, MatchRelationship, MatchTier, PersonRole } from './types';

/**
 * How strongly two name mentions point at a real connection. A match starts
 * from the name, then gains or loses points on how rare the name is and
 * whether the places and years agree. Tuned against the hand-made links in
 * related_records and re-checked from Admin → Related Records → Quality.
 *
 * Bump RULES_VERSION when the numbers change so stored matches are recomputed.
 */
export const RULES_VERSION = 1;

export const TIER_MINIMUM: Record<MatchTier, number> = { strong: 78, likely: 58, possible: 42 };

export function tierFor(score: number): MatchTier | null {
  if (score >= TIER_MINIMUM.strong) return 'strong';
  if (score >= TIER_MINIMUM.likely) return 'likely';
  return score >= TIER_MINIMUM.possible ? 'possible' : null;
}

type Named = Pick<IndexedPerson, 'given' | 'given_key' | 'surname' | 'surname_key'>;
type Placed = Pick<IndexedPerson, 'state' | 'county' | 'locality' | 'year'>;

export interface Evidence {
  points: number;
  reason: string;
}

export interface NameEvidence extends Evidence {
  /** Same surname but clearly different first names: family at most, never the same person. */
  family: boolean;
}

type GivenMatch = 'exact' | 'nickname' | 'variant' | 'initial' | 'missing' | 'different';

function compareGiven(a: string | null, b: string | null): GivenMatch {
  if (!a || !b) return 'missing';
  if (a === b) return a.length === 1 ? 'initial' : 'exact';
  // "J. Smith" against "John Smith".
  if (a.length === 1 || b.length === 1) return a[0] === b[0] ? 'initial' : 'different';
  if (areNameEquivalents(a, b)) return 'nickname';
  const kind = matchWord(a, b);
  return kind === 'sound' || kind === 'slip' ? 'variant' : 'different';
}

/** What two names have in common, or null when it isn't enough to mean anything. */
export function compareNames(a: Named, b: Named): NameEvidence | null {
  if (!a.surname_key || !b.surname_key) return null;
  const given = compareGiven(a.given_key, b.given_key);

  if (a.surname_key === b.surname_key) {
    switch (given) {
      case 'exact': return { points: 50, reason: 'Same name', family: false };
      case 'nickname': return { points: 46, reason: `Same name (${a.given} / ${b.given})`, family: false };
      case 'variant': return { points: 42, reason: `Similar first name (${a.given} / ${b.given})`, family: false };
      case 'initial': return { points: 30, reason: 'Same surname and first initial', family: false };
      case 'missing': return { points: 22, reason: 'Same surname', family: false };
      default: return { points: 20, reason: 'Same surname', family: true };
    }
  }

  // A differently spelled surname only counts with the first name behind it.
  if (given !== 'exact' && given !== 'nickname') return null;
  const kind = matchWord(a.surname_key, b.surname_key);
  if (kind !== 'sound' && kind !== 'slip') return null;
  return { points: 38, reason: `Similar spelling (${a.surname} / ${b.surname})`, family: false };
}

/**
 * Rare names say more: "Stockbridge" in two records is a lead, "Jackson" in
 * two records is not. `surnameRows` is how many index rows carry the surname,
 * `nameRecords` how many records carry this first name with it.
 */
export function rarityPoints(surnameRows: number, nameRecords: number): number {
  const surname = surnameRows <= 6 ? 14 : surnameRows <= 25 ? 9 : surnameRows <= 80 ? 4 : surnameRows <= 250 ? 0 : -8;
  const name = nameRecords <= 3 ? 10 : nameRecords <= 8 ? 6 : nameRecords <= 20 ? 0 : -10;
  return surname + name;
}

const titleCase = (s: string) => s.replace(/(^|[\s.'-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());

export function comparePlaces(a: Placed, b: Placed): Evidence | null {
  if (a.state && b.state && a.state !== b.state) return { points: -14, reason: `Different states (${a.state} / ${b.state})` };
  if (a.county && b.county && a.county === b.county) {
    const state = a.state ?? b.state;
    return { points: 20, reason: `Same county (${titleCase(a.county)}${state ? `, ${state}` : ''})` };
  }
  // A locality that is only the state's name ("maine") is a state match, below.
  const sameLocality = a.locality && a.locality === b.locality && a.locality !== a.state?.toLowerCase();
  if (sameLocality) return { points: 14, reason: 'Same place' };
  if (a.state && b.state) return { points: 9, reason: `Same state (${a.state})` };
  return null;
}

// Past this many years apart two records can't be one person's.
export const LIFETIME_YEARS = 100;

export function compareYears(a: Placed, b: Placed): Evidence | null {
  if (!a.year || !b.year) return null;
  const gap = Math.abs(a.year - b.year);
  const years = a.year === b.year ? `${a.year}` : `${Math.min(a.year, b.year)} and ${Math.max(a.year, b.year)}`;
  if (gap <= 5) return { points: 10, reason: gap === 0 ? `Same year (${years})` : `Within ${gap} years (${years})` };
  if (gap <= 25) return { points: 6, reason: `Within ${gap} years (${years})` };
  if (gap <= 50) return { points: 0, reason: `${gap} years apart` };
  if (gap <= 75) return { points: -10, reason: `${gap} years apart` };
  return { points: -30, reason: `${gap} years apart` };
}

const HOLDER = new Set<PersonRole>(['enslaver', 'buyer']);
const SUBJECT = new Set<PersonRole>(['principal', 'enslaved']);

/** What it means that these two roles carry the same name. */
export function relationshipFor(a: PersonRole, b: PersonRole): MatchRelationship {
  if (SUBJECT.has(a) && SUBJECT.has(b)) return 'same_person';
  if (HOLDER.has(a) && HOLDER.has(b)) return 'same_enslaver';
  if ((HOLDER.has(a) && SUBJECT.has(b)) || (SUBJECT.has(a) && HOLDER.has(b))) return 'enslaver_link';
  return 'named_in_both';
}

/** The line a reader sees for a match, from the side of the record they are on. */
export function relationshipLabel(
  relationship: MatchRelationship,
  self: { name: string; role: PersonRole },
  other: { name: string; role: PersonRole },
): string {
  switch (relationship) {
    case 'same_person':
      return 'Possibly the same person';
    case 'same_enslaver':
      return `Same enslaver: ${self.name}`;
    case 'enslaver_link':
      return HOLDER.has(self.role)
        ? `${self.name}, the enslaver named here, has a record`
        : `${other.name} is named as an enslaver here`;
    case 'family':
      return 'Possible family';
    default:
      return `${SUBJECT.has(self.role) ? other.name : self.name} is named in both records`;
  }
}
