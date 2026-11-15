import type { SupabaseClient } from '@supabase/supabase-js';
import type { Collection } from '@/lib/types';
import { getRecordTitle } from '@/lib/collections/helpers';
import { openedTogether } from '@/lib/research/community';
import { computeMatches, matchRecord, MATCH_COLUMNS, type MatchStatus, type StoredMatch } from './matches';
import { collectionOfRow } from './related';
import { relationshipLabel } from './score';
import type { MatchTier, RecordRef } from './types';

// Server-only. What the admin review queue reads, and the check of the matcher
// against links people have confirmed.

// Never shown side by side: long text, bookkeeping, and internals.
const HIDDEN = new Set(['id', 'slug', 'ocr_text', 'ocr_json', 'image_path', 'image_url', 'created_at', 'updated_at', 'embedding', 'tsv', 'transcription']);
const MAX_FIELDS = 14;
const MAX_VALUE = 160;

export interface ReviewRecord {
  title: string;
  collectionName: string;
  /** Null when the record or its collection no longer exists. */
  url: string | null;
  /** The person in this record the match is about. */
  person: string;
  fields: { label: string; value: string }[];
  /** How member activity names this record (its collection, and its slug or id). */
  activityKey: { collectionSlug: string; slugs: string[] } | null;
}

export interface ReviewMatch {
  id: string;
  tier: MatchTier;
  score: number;
  status: MatchStatus;
  flags: number;
  label: string;
  reasons: string[];
  /** Members who opened both records: a sign, apart from the names, that they belong together. */
  openedTogether: number;
  a: ReviewRecord;
  b: ReviewRecord;
}

export type ReviewFilter = 'review' | 'flagged' | 'strong' | 'likely' | 'possible' | 'confirmed' | 'rejected';

export const REVIEW_PAGE_SIZE = 10;

const label = (column: string) => column.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

async function loadRecord(
  supabase: SupabaseClient,
  ref: RecordRef,
  collections: Collection[],
  person: string,
): Promise<ReviewRecord> {
  const onTable = collections.filter((c) => c.table_name === ref.table_name);
  const { data } = onTable.length
    ? await supabase.from(ref.table_name).select('*').eq('id', ref.record_id).maybeSingle()
    : { data: null };
  const row = data as Record<string, unknown> | null;
  const collection = row ? collectionOfRow(onTable, row) : null;
  if (!row || !collection) return { title: 'Record no longer exists', collectionName: ref.table_name, url: null, person, fields: [], activityKey: null };

  const fields = Object.entries(row)
    .filter(([key, value]) => !HIDDEN.has(key) && value !== null && value !== '' && typeof value !== 'object')
    .slice(0, MAX_FIELDS)
    .map(([key, value]) => ({ label: label(key), value: String(value).slice(0, MAX_VALUE) }));

  return {
    title: getRecordTitle(row, collection),
    collectionName: collection.name,
    url: `/collection/${collection.slug}/${encodeURIComponent(String(row.slug || row.id))}`,
    person,
    fields,
    activityKey: { collectionSlug: collection.slug, slugs: [...new Set([String(row.slug || row.id), String(row.id)])] },
  };
}

/** One page of matches for review, each with both records' fields side by side. */
export async function loadReviewQueue(
  supabase: SupabaseClient,
  filter: ReviewFilter,
  page: number,
  acrossCollectionsOnly: boolean,
): Promise<{ matches: ReviewMatch[]; count: number }> {
  let query = supabase.from('record_matches').select(MATCH_COLUMNS, { count: 'exact' });

  if (filter === 'confirmed' || filter === 'rejected') query = query.eq('status', filter);
  else query = query.eq('status', 'auto');
  if (filter === 'flagged') query = query.gt('flag_count', 0);
  if (filter === 'strong' || filter === 'likely' || filter === 'possible') query = query.eq('tier', filter);
  // A yearly list matches its own earlier years by the thousand; the links
  // worth a person's time are the ones between collections.
  if (acrossCollectionsOnly) query = query.eq('same_table', false);

  const { data, count, error } = await query
    .order('flag_count', { ascending: false })
    .order('score', { ascending: false })
    .order('id')
    .range((page - 1) * REVIEW_PAGE_SIZE, page * REVIEW_PAGE_SIZE - 1);
  if (error) throw new Error(error.message);

  const { data: collectionsRaw } = await supabase.from('collections').select('*').not('table_name', 'is', null);
  const collections = (collectionsRaw ?? []) as Collection[];

  const matches = await Promise.all(
    ((data ?? []) as unknown as StoredMatch[]).map(async (m): Promise<ReviewMatch> => {
      const [a, b] = await Promise.all([
        loadRecord(supabase, { table_name: m.a_table, record_id: m.a_record_id }, collections, m.a_name),
        loadRecord(supabase, { table_name: m.b_table, record_id: m.b_record_id }, collections, m.b_name),
      ]);
      // Zero until the research activity tables exist, or when nobody has opened both.
      const together = a.activityKey && b.activityKey
        ? await openedTogether(supabase, a.activityKey, b.activityKey).catch(() => 0)
        : 0;
      return {
        id: m.id,
        openedTogether: together,
        tier: m.tier,
        score: m.score,
        status: m.status,
        flags: m.flag_count,
        label: relationshipLabel(m.relationship, { name: m.a_name, role: m.a_role }, { name: m.b_name, role: m.b_role }),
        reasons: m.reasons,
        a,
        b,
      };
    }),
  );
  return { matches, count: count ?? 0 };
}

export interface QualityReport {
  /** Links made or confirmed by a person, counted from each of their two records. */
  known: number;
  found: number;
  /** Of those found, how many the public sees (strong or likely). */
  shown: number;
  missed: { from: string; to: string }[];
  confirmed: number;
  rejected: number;
}

/**
 * How the matcher does against links a person has vouched for: every hand-made
 * link, tried from both of its records. Run after changing the scoring rules.
 */
export async function qualityReport(supabase: SupabaseClient): Promise<QualityReport> {
  const [{ data: curated }, confirmed, rejected] = await Promise.all([
    supabase.from('related_records').select('source_table,source_record_id,source_name,target_table,target_record_id,target_name'),
    supabase.from('record_matches').select('id', { count: 'exact', head: true }).eq('status', 'confirmed'),
    supabase.from('record_matches').select('id', { count: 'exact', head: true }).eq('status', 'rejected'),
  ]);

  const report: QualityReport = {
    known: 0, found: 0, shown: 0, missed: [],
    confirmed: confirmed.count ?? 0, rejected: rejected.count ?? 0,
  };
  for (const link of curated ?? []) {
    const sides = [
      [link.source_table, link.source_record_id, link.source_name, link.target_table, link.target_record_id, link.target_name],
      [link.target_table, link.target_record_id, link.target_name, link.source_table, link.source_record_id, link.source_name],
    ] as const;
    for (const [fromTable, fromId, fromName, toTable, toId, toName] of sides) {
      report.known++;
      const matches = await computeMatches(supabase, { table_name: fromTable, record_id: fromId });
      const hit = matches.find((m) => m.other.table_name === toTable && m.other.record_id === toId);
      if (!hit) report.missed.push({ from: fromName ?? fromId, to: toName ?? toId });
      else {
        report.found++;
        if (hit.tier !== 'possible') report.shown++;
      }
    }
  }
  return report;
}

/**
 * Match the next records of a collection that haven't been matched yet, so the
 * review queue fills without waiting for each record to be opened.
 */
export async function matchNextRecords(
  supabase: SupabaseClient,
  collectionId: string,
  afterRecordId: string | null,
  size = 40,
): Promise<{ matched: number; found: number; next: string | null }> {
  // Walks the collection's own index rows in id order, a page of people at a time.
  let query = supabase
    .from('archive_people')
    .select('table_name, record_id')
    .eq('collection_id', collectionId)
    .eq('person_no', 0)
    .order('record_id')
    .limit(size * 3);
  if (afterRecordId) query = query.gt('record_id', afterRecordId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const refs: RecordRef[] = [];
  for (const row of (data ?? []) as RecordRef[]) {
    // Alternate spellings repeat person 0, so the same record can come back twice.
    if (refs[refs.length - 1]?.record_id !== row.record_id) refs.push(row);
    if (refs.length >= size) break;
  }
  if (refs.length === 0) return { matched: 0, found: 0, next: null };

  let found = 0;
  // One at a time: this shares the database with the live site.
  for (const ref of refs) found += await matchRecord(supabase, ref);
  return { matched: refs.length, found, next: refs[refs.length - 1].record_id };
}
