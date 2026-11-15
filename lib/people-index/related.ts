import type { SupabaseClient } from '@supabase/supabase-js';
import type { Collection, RelatedMatch, RelatedRecord, RelatedRecordsResponse } from '@/lib/types';
import { accessFor, type ViewerAccess } from '@/lib/collections/access';
import { NAME_FIELDS, getRecordTitle } from '@/lib/collections/helpers';
import { quoted } from '@/lib/collections/matching';
import { getColumnTypes } from '@/lib/import/table-schema';
import { ensureMatched, matchesOf, type MatchView } from './matches';
import { relationshipLabel } from './score';
import { indexReady } from './store';
import type { RecordRef } from './types';

// Server-only: reads with the service-role client, then withholds whatever the
// viewer's membership doesn't cover.

export interface Viewer extends ViewerAccess {
  isAdmin: boolean;
}

const MAX_SHOWN = 12;

type Row = Record<string, unknown>;

/** The collection a row belongs to: tabs can share one table, told apart by a tag column. */
export function collectionOfRow(collections: Collection[], row: Row | null): Collection | null {
  const tagged = row
    ? collections.find(
        (c) =>
          c.discriminator_column &&
          c.discriminator_value &&
          String(row[c.discriminator_column] ?? '').toLowerCase() === c.discriminator_value.toLowerCase(),
      )
    : null;
  return tagged ?? collections.find((c) => !c.discriminator_column) ?? collections[0] ?? null;
}

/** Rows by id from one table, reading only what a title and a link need (never the page text). */
async function titleRows(supabase: SupabaseClient, tableName: string, ids: string[], collections: Collection[]) {
  const columns = await getColumnTypes(tableName).catch(() => null);
  if (!columns?.has('id') || ids.length === 0) return new Map<string, Row>();
  const wanted = new Set(['id', 'slug', 'first_name', 'last_name', ...NAME_FIELDS]);
  for (const c of collections) {
    for (const column of [...(c.title_columns ?? []), ...(c.display_columns ?? []).slice(0, 2)]) wanted.add(column);
    if (c.discriminator_column) wanted.add(c.discriminator_column);
  }
  const select = [...wanted].filter((c) => columns.has(c)).map(quoted).join(',');
  const { data } = await supabase.from(tableName).select(select).in('id', [...new Set(ids)]);
  return new Map(((data ?? []) as unknown as Row[]).map((row) => [String(row.id), row]));
}

interface Resolved {
  collection: Collection;
  row: Row;
}

/** Looks up the records behind a set of references, with the collection each one is shown under. */
export async function resolveRecords(supabase: SupabaseClient, refs: RecordRef[], collections: Collection[]) {
  const byTable = new Map<string, string[]>();
  for (const ref of refs) {
    const ids = byTable.get(ref.table_name);
    if (ids) ids.push(ref.record_id);
    else byTable.set(ref.table_name, [ref.record_id]);
  }
  const resolved = new Map<string, Resolved>();
  await Promise.all(
    [...byTable].map(async ([table, ids]) => {
      const onTable = collections.filter((c) => c.table_name === table);
      if (onTable.length === 0) return;
      const rows = await titleRows(supabase, table, ids, onTable);
      for (const [id, row] of rows) {
        const collection = collectionOfRow(onTable, row);
        if (collection) resolved.set(`${table}\u0000${id}`, { collection, row });
      }
    }),
  );
  return (ref: RecordRef) => resolved.get(`${ref.table_name}\u0000${ref.record_id}`) ?? null;
}

function shownTo(viewer: Viewer, match: MatchView): boolean {
  if (match.status === 'confirmed') return true;
  // "Possible" matches are leads for review, not something to publish.
  return match.tier !== 'possible' || viewer.isAdmin;
}

/**
 * Everything the Related Records panel shows for one record: the links made by
 * hand, then the matcher's, best first.
 */
export async function loadRelatedRecords(
  supabase: SupabaseClient,
  collection: Collection,
  recordId: string,
  viewer: Viewer,
): Promise<RelatedRecordsResponse> {
  const tableName = collection.table_name!;
  const self: RecordRef = { table_name: tableName, record_id: recordId };

  const [{ data: curatedRaw }, { data: collectionsRaw }, ready] = await Promise.all([
    supabase
      .from('related_records')
      .select('*')
      .or(`source_record_id.eq.${recordId},target_record_id.eq.${recordId}`)
      .order('display_priority'),
    supabase.from('collections').select('*').eq('is_published', true).not('table_name', 'is', null),
    indexReady(supabase),
  ]);
  const collections = (collectionsRaw ?? []) as Collection[];

  // A stored id can belong to another table's record; keep the links that are this record's.
  const curated = ((curatedRaw ?? []) as RelatedRecord[]).filter(
    (r) =>
      (r.source_record_id === recordId && r.source_table === tableName) ||
      (r.target_record_id === recordId && r.target_table === tableName),
  );

  let matches: MatchView[] = [];
  if (ready) {
    await ensureMatched(supabase, self);
    matches = (await matchesOf(supabase, self)).filter((m) => shownTo(viewer, m));
  }

  const find = await resolveRecords(
    supabase,
    [
      ...curated.flatMap((r) => [
        { table_name: r.source_table, record_id: r.source_record_id },
        { table_name: r.target_table, record_id: r.target_record_id },
      ]),
      ...matches.map((m) => m.other),
    ],
    collections,
  );
  const lockFor = (c: Collection) => (viewer.isAdmin ? undefined : accessFor(c, viewer).reason);

  // Hand-made links: the collection and title are read from the record as it
  // is now, so a renamed collection or a corrected name can't leave a link
  // pointing at a page that no longer exists.
  const shownCurated: RelatedRecord[] = [];
  const curatedKeys = new Set<string>();
  for (const rel of curated) {
    const source = find({ table_name: rel.source_table, record_id: rel.source_record_id });
    const target = find({ table_name: rel.target_table, record_id: rel.target_record_id });
    if (!source || !target) continue;
    const isSource = rel.source_record_id === recordId && rel.source_table === tableName;
    const other = isSource ? target : source;
    const locked = lockFor(other.collection);
    curatedKeys.add(`${isSource ? rel.target_table : rel.source_table}\u0000${isSource ? rel.target_record_id : rel.source_record_id}`);
    const name = (side: Resolved) => (side === other && locked ? null : getRecordTitle(side.row, side.collection));
    // Only what the panel shows: the stored row also carries who created it.
    shownCurated.push({
      id: rel.id,
      source_record_id: rel.source_record_id,
      source_table: rel.source_table,
      source_collection_slug: source.collection.slug,
      source_collection: source.collection.name,
      source_name: name(source),
      target_record_id: rel.target_record_id,
      target_table: rel.target_table,
      target_collection_slug: target.collection.slug,
      target_collection: target.collection.name,
      target_name: name(target),
      relationship_type: rel.relationship_type,
      // A members-only record's own note can name the person.
      relationship_note: locked ? null : rel.relationship_note,
      display_priority: rel.display_priority,
      is_bidirectional: rel.is_bidirectional,
      is_featured: rel.is_featured,
      locked,
    });
  }

  const shownMatches: RelatedMatch[] = [];
  for (const match of matches) {
    if (shownMatches.length >= MAX_SHOWN) break;
    if (curatedKeys.has(`${match.other.table_name}\u0000${match.other.record_id}`)) continue;
    const other = find(match.other);
    // The record or its collection is gone or unpublished.
    if (!other) continue;
    const base = {
      matchId: match.id,
      tier: match.tier,
      verified: match.status === 'confirmed',
      collectionSlug: other.collection.slug,
      collectionName: other.collection.name,
    };
    const locked = lockFor(other.collection);
    if (locked) {
      // One card per locked collection: that a match exists, and nothing else.
      if (!shownMatches.some((m) => m.locked && m.collectionSlug === base.collectionSlug)) {
        shownMatches.push({ ...base, verified: false, locked });
      }
      continue;
    }
    const title = getRecordTitle(other.row, other.collection);
    shownMatches.push({
      ...base,
      id: match.other.record_id,
      slug: String(other.row.slug || match.other.record_id),
      // Some collections title a record by a year or a number (a voyage's
      // "1791.0"); the person who matched says more.
      name: /\p{L}{2}/u.test(title) ? title : match.other.name,
      label: relationshipLabel(match.relationship, match.self, match.other),
      reasons: match.reasons,
    });
  }

  // Confirmed links lead, then the matcher's own order (best first).
  shownMatches.sort((a, b) => Number(b.verified) - Number(a.verified));

  return { curated: shownCurated, matches: shownMatches, canFlag: viewer.signedIn };
}
