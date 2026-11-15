import type { SupabaseClient } from '@supabase/supabase-js';
import { findMatches } from './match';
import { RULES_VERSION } from './score';
import { peopleLookup, peopleOf } from './store';
import type { MatchRelationship, MatchSide, MatchTier, PairMatch, PersonRole, RecordRef } from './types';

// Server-only. record_matches holds each pair once; these read and write it
// from the side of one record.

export type MatchStatus = 'auto' | 'confirmed' | 'rejected';

/** A row of record_matches. */
export interface StoredMatch {
  id: string;
  a_table: string;
  a_record_id: string;
  a_collection_id: string;
  a_name: string;
  a_role: PersonRole;
  b_table: string;
  b_record_id: string;
  b_collection_id: string;
  b_name: string;
  b_role: PersonRole;
  relationship: MatchRelationship;
  score: number;
  tier: MatchTier;
  reasons: string[];
  status: MatchStatus;
  flag_count: number;
  reviewed_at: string | null;
}

export const MATCH_COLUMNS =
  'id,a_table,a_record_id,a_collection_id,a_name,a_role,b_table,b_record_id,b_collection_id,b_name,b_role,relationship,score,tier,reasons,status,flag_count,reviewed_at';

/** A stored match seen from one of its two records. */
export interface MatchView {
  id: string;
  self: MatchSide;
  other: MatchSide;
  relationship: MatchRelationship;
  score: number;
  tier: MatchTier;
  reasons: string[];
  status: MatchStatus;
}

const sideOf = (m: StoredMatch, side: 'a' | 'b'): MatchSide => ({
  table_name: m[`${side}_table`],
  record_id: m[`${side}_record_id`],
  collection_id: m[`${side}_collection_id`],
  name: m[`${side}_name`],
  role: m[`${side}_role`],
});

/** A pair is stored with the record that sorts first as "a", so each pair has one row. */
function ordered(match: PairMatch): [MatchSide, MatchSide] {
  const { self, other } = match;
  const selfFirst = self.table_name === other.table_name
    ? self.record_id < other.record_id
    : self.table_name < other.table_name;
  return selfFirst ? [self, other] : [other, self];
}

async function storeMatches(supabase: SupabaseClient, ref: RecordRef, matches: PairMatch[]): Promise<void> {
  if (matches.length > 0) {
    const now = new Date().toISOString();
    const rows = matches.map((m) => {
      const [a, b] = ordered(m);
      // `status` is left out on purpose: an upsert then leaves an admin's
      // confirm or reject as it is and only refreshes the scoring.
      return {
        a_table: a.table_name, a_record_id: a.record_id, a_collection_id: a.collection_id, a_name: a.name, a_role: a.role,
        b_table: b.table_name, b_record_id: b.record_id, b_collection_id: b.collection_id, b_name: b.name, b_role: b.role,
        relationship: m.relationship, score: m.score, tier: m.tier, reasons: m.reasons,
        rules_version: RULES_VERSION, updated_at: now,
      };
    });
    const { error } = await supabase
      .from('record_matches')
      .upsert(rows, { onConflict: 'a_table,a_record_id,b_table,b_record_id' });
    if (error) throw new Error(`Couldn't save matches: ${error.message}`);
  }
  const { error } = await supabase
    .from('record_match_runs')
    .upsert({ ...ref, rules_version: RULES_VERSION, matched_at: new Date().toISOString() });
  if (error) throw new Error(`Couldn't record the match run: ${error.message}`);
}

/** Work out one record's matches from the index, without saving them. */
export async function computeMatches(supabase: SupabaseClient, ref: RecordRef): Promise<PairMatch[]> {
  const people = await peopleOf(supabase, ref);
  if (people.length === 0) return [];
  return findMatches(peopleLookup(supabase), people, { self: ref });
}

/** Work out and save one record's matches. */
export async function matchRecord(supabase: SupabaseClient, ref: RecordRef): Promise<number> {
  const matches = await computeMatches(supabase, ref);
  await storeMatches(supabase, ref, matches);
  return matches.length;
}

/** Match a record the first time it's asked for, and again after the rules change. */
export async function ensureMatched(supabase: SupabaseClient, ref: RecordRef): Promise<void> {
  const { data } = await supabase
    .from('record_match_runs')
    .select('rules_version')
    .eq('table_name', ref.table_name)
    .eq('record_id', ref.record_id)
    .maybeSingle();
  if (data && data.rules_version >= RULES_VERSION) return;
  await matchRecord(supabase, ref);
}

/** Every stored match involving a record, best first, from that record's side. */
export async function matchesOf(supabase: SupabaseClient, ref: RecordRef): Promise<MatchView[]> {
  const [asA, asB] = await Promise.all(
    (['a', 'b'] as const).map((side) =>
      supabase
        .from('record_matches')
        .select(MATCH_COLUMNS)
        .eq(`${side}_table`, ref.table_name)
        .eq(`${side}_record_id`, ref.record_id)
        .neq('status', 'rejected')
        .order('score', { ascending: false })
        .limit(40),
    ),
  );
  const view = (m: StoredMatch, mine: 'a' | 'b'): MatchView => ({
    id: m.id,
    self: sideOf(m, mine),
    other: sideOf(m, mine === 'a' ? 'b' : 'a'),
    relationship: m.relationship,
    score: m.score,
    tier: m.tier,
    reasons: m.reasons,
    status: m.status,
  });
  return [
    ...((asA.data ?? []) as unknown as StoredMatch[]).map((m) => view(m, 'a')),
    ...((asB.data ?? []) as unknown as StoredMatch[]).map((m) => view(m, 'b')),
  ].sort((x, y) => y.score - x.score);
}
