import type { SupabaseClient } from '@supabase/supabase-js';
import type { Collection, TreeIndividual, ArchiveMatch } from '@/lib/types';
import {
  searchCandidateCollection,
  type MatchValues,
} from '@/lib/collections/matching';
import { mapWithConcurrency } from '@/lib/async';
import { getRecordTitle } from '@/lib/collections/helpers';
import { findMatches } from '@/lib/people-index/match';
import { keysFor } from '@/lib/people-index/names';
import { parsePlace, localityKey, yearIn } from '@/lib/people-index/places';
import { resolveRecords } from '@/lib/people-index/related';
import { indexReady, peopleLookup } from '@/lib/people-index/store';
import type { IndexedPerson, PersonRole } from '@/lib/people-index/types';
import {
  mergeScoredResults,
  searchVariantCollection,
  type VariantSearchInput,
} from './variant-matching';

// Collections searched at once for one person (see findArchiveMatches).
const COLLECTIONS_AT_ONCE = 4;

const NAME_STOP_TOKENS = new Set([
  'jr', 'sr', 'i', 'ii', 'iii', 'iv', 'v', 'mr', 'mrs', 'ms', 'dr',
  'unknown', 'unk', 'infant', 'son', 'daughter', 'of',
]);

function tokenizeName(...parts: (string | null | undefined)[]): string[] {
  const tokens = parts
    .filter((p): p is string => Boolean(p && p.trim()))
    .join(' ')
    .split(/[\s,.;()/\\-]+/)
    .map((t) => t.replace(/[^\p{L}\p{N}'-]/gu, '').toLowerCase())
    .filter((t) => t.length > 1 && !NAME_STOP_TOKENS.has(t));
  return [...new Set(tokens)];
}

interface FindOptions {
  maxCollections?: number;
  perCollection?: number;
  limit?: number;
}

type TreePerson = Pick<
  TreeIndividual,
  'given_name' | 'surname' | 'birth_place' | 'death_place' | 'birth_date' | 'death_date'
>;

// How a record that names the person in another role is described to them.
const ROLE_NOTE: Partial<Record<PersonRole, string>> = {
  enslaver: 'Named as an enslaver',
  buyer: 'Named as a buyer',
  relative: 'Named as a relative',
  household: 'Named in a household',
  associate: 'Named on the record',
};

// A record dated this far outside someone's life isn't about them.
const LIFETIME_MARGIN = 5;
const LONGEST_LIFE = 100;

/**
 * Archive records that may be about a family-tree person, through the people
 * index (lib/people-index): every collection, spelling variants and nicknames
 * included, scored on the name, how rare it is, and place.
 */
async function findInIndex(supabase: SupabaseClient, person: TreePerson, limit: number): Promise<ArchiveMatch[]> {
  const givenWord = (person.given_name ?? '').trim().split(/\s+/)[0] || null;
  const surname = (person.surname ?? '').trim() || null;
  const keys = keysFor(givenWord, surname);
  // The index is searched by surname; a first name alone matches thousands.
  if (!keys.surname_key) return [];

  const place = person.birth_place?.trim() || person.death_place?.trim() || '';
  const subject: IndexedPerson = {
    collection_id: '',
    table_name: '',
    record_id: '',
    person_no: 0,
    role: 'principal',
    source_column: '',
    full_name: [person.given_name, person.surname].filter(Boolean).join(' ').trim(),
    given: givenWord,
    surname,
    ...keys,
    ...parsePlace(place),
    locality: place ? localityKey(place) : null,
    // Records are checked against the whole lifetime below, not one year.
    year: null,
  };

  const born = yearIn(person.birth_date);
  const died = yearIn(person.death_date);
  const earliest = born ?? (died ? died - LONGEST_LIFE : null);
  const latest = died ?? (born ? born + LONGEST_LIFE : null);

  const matches = (await findMatches(peopleLookup(supabase), [subject], { limit: limit * 3 })).filter((m) => {
    const year = m.other.year;
    if (!year || earliest === null || latest === null) return true;
    return year >= earliest - LIFETIME_MARGIN && year <= latest + LIFETIME_MARGIN;
  });

  const { data: collections } = await supabase
    .from('collections')
    .select('*')
    .eq('is_published', true)
    .not('table_name', 'is', null);
  const find = await resolveRecords(supabase, matches.map((m) => m.other), (collections ?? []) as Collection[]);

  const results: ArchiveMatch[] = [];
  for (const m of matches) {
    const record = find(m.other);
    if (!record) continue;
    const slug = String(record.row.slug || m.other.record_id);
    const note = m.relationship === 'family' ? 'Possible family' : ROLE_NOTE[m.other.role];
    const dated = m.other.year && earliest !== null ? [`Dated ${m.other.year}`] : [];
    results.push({
      id: m.other.record_id,
      slug,
      title: getRecordTitle(record.row, record.collection),
      collectionSlug: record.collection.slug,
      collectionName: record.collection.name,
      matchReasons: [...(note ? [note] : []), ...m.reasons, ...dated],
      score: m.score,
      detailUrl: `/collection/${record.collection.slug}?record=${encodeURIComponent(slug)}`,
    });
    if (results.length >= limit) break;
  }
  return results;
}

/**
 * Find archive records that plausibly refer to the same person as a tree
 * individual. Uses the people index once it has been built; until then, the
 * text search across collections that came before it.
 */
export async function findArchiveMatches(
  supabase: SupabaseClient,
  person: TreePerson,
  opts: FindOptions = {}
): Promise<ArchiveMatch[]> {
  const { maxCollections = 30, perCollection = 3, limit = 12 } = opts;

  if (await indexReady(supabase)) return findInIndex(supabase, person, limit);

  const nameTokens = tokenizeName(person.given_name, person.surname);
  // Without at least one usable name token there is nothing to match on.
  if (nameTokens.length === 0) return [];

  const locations = [...new Set(
    [person.birth_place, person.death_place]
      .filter((l): l is string => Boolean(l && l.trim()))
      .map((l) => l.trim())
  )].slice(0, 2);

  const dates = [...new Set(
    [person.birth_date, person.death_date]
      .filter((d): d is string => Boolean(d && String(d).trim()))
      .map((d) => String(d).trim())
  )].slice(0, 2);

  const matchValues: MatchValues = { nameTokens, locations, dates };
  const variantInput: VariantSearchInput = {
    given: tokenizeName(person.given_name),
    surname: tokenizeName(person.surname),
    locations,
  };

  const { data, error } = await supabase
    .from('collections')
    .select('*')
    .eq('is_published', true)
    .not('table_name', 'is', null);

  if (error || !data) return [];

  // Prefer collections that actually declare searchable columns.
  const collections = (data as Collection[])
    .filter((c) => c.table_name)
    .sort(
      (a, b) =>
        (b.search_columns?.length || 0) - (a.search_columns?.length || 0)
    )
    .slice(0, maxCollections);

  // Exact and spelling-variant searches run side by side; each collection keeps
  // its best few records across both. A few collections at a time: each search
  // reads a whole table on the database the live site uses, and firing all of
  // them at once (~60 requests a person) slowed the site down.
  const perCollectionResults = await mapWithConcurrency(
    collections,
    COLLECTIONS_AT_ONCE,
    async (c) => {
      const [exact, variants] = await Promise.all([
        searchCandidateCollection(supabase, c, matchValues, perCollection).catch(() => []),
        searchVariantCollection(supabase, c, variantInput, perCollection).catch(() => []),
      ]);
      return mergeScoredResults(exact, variants).slice(0, perCollection);
    }
  );

  return perCollectionResults
    .flat()
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      slug: r.slug || r.id,
      title: r.name,
      collectionSlug: r.collectionSlug,
      collectionName: r.collectionName,
      matchReasons: r.matchReasons,
      score: r.score,
      detailUrl: `/collection/${r.collectionSlug}?record=${encodeURIComponent(
        r.slug || r.id
      )}`,
    }));
}
