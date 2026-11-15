import { areNameEquivalents, nameEquivalents } from '@/lib/names/nicknames';
import {
  LIFETIME_YEARS,
  compareNames,
  comparePlaces,
  compareYears,
  rarityPoints,
  relationshipFor,
  tierFor,
  TIER_MINIMUM,
} from './score';
import type { IndexedPerson, MatchRelationship, PairMatch, RecordRef } from './types';

/** The index reads matching needs. Backed by archive_people (store.ts). */
export interface PeopleLookup {
  /** People with this surname (up to `limit`), and how many index rows carry it. */
  bySurname(surnameKey: string, limit: number): Promise<{ rows: IndexedPerson[]; total: number }>;
  /** People with this surname and one of these first names. */
  byName(surnameKey: string, givenKeys: string[]): Promise<IndexedPerson[]>;
  /** People whose surname sounds like this one, with one of these first names. */
  bySurnameSound(soundex: string, givenKeys: string[]): Promise<IndexedPerson[]>;
  /** Everyone named in these records. */
  byRecords(refs: RecordRef[]): Promise<IndexedPerson[]>;
}

export interface MatchOptions {
  /** The record being matched, left out of its own results. */
  self?: RecordRef;
  limit?: number;
  /** How many of the results may come from the record's own table. */
  sameTableLimit?: number;
}

// Named people looked up per record; a tax-list household can name a dozen.
const MAX_LOOKUPS = 6;
// Same-surname rows read for family links and first-name variants.
const SURNAME_SAMPLE = 300;
// A surname on more rows than this is too common for "same surname" to mean family.
const FAMILY_SURNAME_LIMIT = 40;
// Candidates whose other people are read to look for a second name in common.
const CORROBORATE_TOP = 60;
// A second person named in both records.
const CORROBORATION_POINTS = 22;
// Links through a relative, household member or associate carry less than the record's own subject.
const SIDE_ROLE_PENALTY = 6;
const ENSLAVED_AS_ENSLAVER_PENALTY = 25;

const key = (r: RecordRef) => `${r.table_name}\u0000${r.record_id}`;
const SIDE_ROLES = new Set(['relative', 'household', 'associate']);
const SUBJECT_ROLES = new Set(['principal', 'enslaved']);

interface Candidate {
  self: IndexedPerson;
  other: IndexedPerson;
  relationship: MatchRelationship;
  score: number;
  reasons: string[];
  /** Held below "likely": nothing but the name connects the two. */
  capped: boolean;
  /** Matched on a whole name, not a surname or an initial. */
  fullName: boolean;
}

function sameFirstName(a: IndexedPerson, b: IndexedPerson): boolean {
  return Boolean(a.given_key && b.given_key && a.given_key.length > 1 && areNameEquivalents(a.given_key, b.given_key));
}

/** A second person the two records share, besides the pair already matched. */
function sharedSecondPerson(
  mine: IndexedPerson[],
  theirs: IndexedPerson[],
  matched: Candidate,
): { mine: IndexedPerson; theirs: IndexedPerson } | null {
  for (const a of mine) {
    if (a.person_no === matched.self.person_no) continue;
    for (const b of theirs) {
      if (b.person_no === matched.other.person_no) continue;
      // First-name-only people (most enslaved people) corroborate by first
      // name; anyone with a surname has to match on the whole name.
      const same = a.surname_key && b.surname_key
        ? (compareNames(a, b)?.points ?? 0) >= 38
        : !a.surname_key && !b.surname_key && sameFirstName(a, b);
      if (same) return { mine: a, theirs: b };
    }
  }
  return null;
}

/**
 * Records connected to a set of people (one record's, or one family-tree
 * person). Every candidate is found by name through the index, then scored on
 * the name, how rare it is, place, years, and whether the two records share a
 * second person.
 */
export async function findMatches(
  lookup: PeopleLookup,
  people: IndexedPerson[],
  options: MatchOptions = {},
): Promise<PairMatch[]> {
  const { self, limit = 16, sameTableLimit = 6 } = options;
  const selfKey = self ? key(self) : null;

  const named = people.filter((p) => p.surname_key).slice(0, MAX_LOOKUPS);
  const best = new Map<string, Candidate>();

  await Promise.all(named.map(async (person) => {
    const givenKeys = person.given_key && person.given_key.length > 1 ? nameEquivalents(person.given_key) : [];
    const [surname, exact, sound] = await Promise.all([
      lookup.bySurname(person.surname_key!, SURNAME_SAMPLE),
      givenKeys.length ? lookup.byName(person.surname_key!, givenKeys) : Promise.resolve([]),
      givenKeys.length && person.surname_sx ? lookup.bySurnameSound(person.surname_sx, givenKeys) : Promise.resolve([]),
    ]);

    const nameRecords = new Set(exact.map(key)).size;
    const seen = new Set<string>();
    for (const other of [...exact, ...sound, ...surname.rows]) {
      const recordKey = key(other);
      if (recordKey === selfKey) continue;
      const rowKey = `${recordKey}\u0000${other.person_no}\u0000${other.surname_key}`;
      if (seen.has(rowKey)) continue;
      seen.add(rowKey);

      const name = compareNames(person, other);
      if (!name) continue;
      const place = comparePlaces(person, other);
      const years = compareYears(person, other);
      const gap = person.year && other.year ? Math.abs(person.year - other.year) : 0;

      let relationship = relationshipFor(person.role, other.role);
      let score: number;
      let rare = false;
      let capped = false;
      if (name.family) {
        // Same surname, different first names: family only when the surname is
        // uncommon and the two are in the same place within living memory.
        const samePlace = (place?.points ?? 0) >= 14 || (surname.total <= 6 && (place?.points ?? 0) > 0);
        if (surname.total > FAMILY_SURNAME_LIMIT || !samePlace || gap > 60) continue;
        relationship = 'family';
        score = Math.min(70, name.points + rarityPoints(surname.total, 20) + (place?.points ?? 0) + Math.max(years?.points ?? 0, 0));
      } else {
        if (relationship === 'same_person' && gap > LIFETIME_YEARS) continue;
        const sameSurname = person.surname_key === other.surname_key;
        // A variant spelling's own count says nothing about how common the name is.
        const rarity = sameSurname ? rarityPoints(surname.total, Math.max(nameRecords, 1)) : 0;
        score = name.points + rarity + (place?.points ?? 0) + (years?.points ?? 0);
        if (SIDE_ROLES.has(person.role) || SIDE_ROLES.has(other.role)) score -= SIDE_ROLE_PENALTY;
        // Someone recorded as enslaved sharing a name with an enslaver elsewhere is almost never that enslaver.
        if (relationship === 'enslaver_link' && (person.role === 'enslaved' || other.role === 'enslaved')) {
          score -= ENSLAVED_AS_ENSLAVER_PENALTY;
        }
        // A name alone is a lead, not a match: without a place in common the
        // score stays below "likely", unless the surname is rare enough to
        // carry it (with years that agree, or on its own when very rare).
        const placeAgrees = (place?.points ?? 0) > 0;
        const yearsAgree = (years?.points ?? 0) > 0;
        const conflict = (place?.points ?? 0) < 0;
        const carried = !conflict && sameSurname && (yearsAgree ? surname.total <= 25 : surname.total <= 6);
        capped = !placeAgrees && !carried;
        rare = sameSurname && surname.total <= 25;
      }
      // Between otherwise equal matches, another collection is the more useful lead.
      if (self && other.table_name !== self.table_name) score += 2;
      if (capped) score = Math.min(score, TIER_MINIMUM.likely - 1);

      const current = best.get(recordKey);
      if (current && current.score >= score) continue;
      const reasons = [name.reason];
      if (rare) reasons.push('Uncommon surname');
      if (place) reasons.push(place.reason);
      if (years) reasons.push(years.reason);
      best.set(recordKey, { self: person, other, relationship, score, reasons, capped, fullName: name.points >= 38 });
    }
  }));

  // A second shared person can lift a match a whole tier, so check the ones in reach.
  const inReach = [...best.values()]
    .filter((c) => c.score >= TIER_MINIMUM.possible - CORROBORATION_POINTS)
    .sort((a, b) => b.score - a.score)
    .slice(0, CORROBORATE_TOP);

  if (people.length > 1 && inReach.length > 0) {
    const theirPeople = new Map<string, IndexedPerson[]>();
    for (const row of await lookup.byRecords(inReach.map((c) => c.other))) {
      const list = theirPeople.get(key(row));
      if (list) list.push(row);
      else theirPeople.set(key(row), [row]);
    }
    for (const candidate of inReach) {
      // A shared first name only backs up a whole-name match; two records with
      // a "Smith" and a "Sam" each share nothing.
      if (!candidate.fullName && candidate.relationship !== 'family') continue;
      const shared = sharedSecondPerson(people, theirPeople.get(key(candidate.other)) ?? [], candidate);
      if (!shared) continue;
      candidate.score += CORROBORATION_POINTS;
      const subjects = SUBJECT_ROLES.has(shared.mine.role) && SUBJECT_ROLES.has(shared.theirs.role);
      if (subjects && candidate.relationship !== 'same_person' && candidate.relationship !== 'family') {
        // Sam, enslaved by Richard Renard, in both records: the link is Sam
        // himself, and the enslaver's name is the evidence for it.
        candidate.reasons[0] = `Both name ${candidate.self.full_name}`;
        candidate.reasons.unshift(`Same first name (${shared.mine.full_name})`);
        candidate.relationship = 'same_person';
        candidate.self = shared.mine;
        candidate.other = shared.theirs;
      } else {
        candidate.reasons.push(`Both also name ${shared.mine.full_name}`);
      }
    }
  }

  const matches: PairMatch[] = [];
  for (const c of inReach) {
    // Shared surname and place never proves more than a likely family link.
    const ceiling = c.relationship === 'family' ? TIER_MINIMUM.strong - 1 : 100;
    const score = Math.max(0, Math.min(ceiling, Math.round(c.score)));
    const tier = tierFor(score);
    if (!tier) continue;
    matches.push({
      self: {
        table_name: c.self.table_name, record_id: c.self.record_id, collection_id: c.self.collection_id,
        name: c.self.full_name, role: c.self.role,
      },
      other: {
        table_name: c.other.table_name, record_id: c.other.record_id, collection_id: c.other.collection_id,
        name: c.other.full_name, role: c.other.role, year: c.other.year,
      },
      relationship: c.relationship,
      score,
      tier,
      reasons: c.reasons,
    });
  }
  // A yearly tax list or a captain's voyages can fill the whole list with one
  // table's entries, so the record's own table only gets a share of it.
  let sameTable = 0;
  return matches
    .sort((a, b) => b.score - a.score)
    .filter((m) => !self || m.other.table_name !== self.table_name || ++sameTable <= sameTableLimit)
    .slice(0, limit);
}
