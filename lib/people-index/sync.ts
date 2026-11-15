import type { SupabaseClient } from '@supabase/supabase-js';
import type { Collection } from '@/lib/types';
import { quoted } from '@/lib/collections/matching';
import { getColumnTypes } from '@/lib/import/table-schema';
import { planColumns, type ColumnPlan } from './columns';
import { extractPeople } from './extract';
import { PEOPLE_TABLE, isMissingTable, resetIndexReady } from './store';
import type { IndexedPerson } from './types';

// Server-only. Keeps archive_people in step with the collection tables: built
// in chunks from the admin Index tab, and updated when records are imported,
// edited or deleted.

/** What indexing needs to know about a collection. */
export type IndexableCollection = Pick<
  Collection,
  'id' | 'name' | 'table_name' | 'discriminator_column' | 'discriminator_value' | 'region' | 'era' | 'title_columns'
>;

export const INDEXABLE_COLUMNS = 'id,name,table_name,discriminator_column,discriminator_value,region,era,title_columns';

const INSERT_BATCH = 500;
const ID_BATCH = 100;

interface TablePlan {
  plan: ColumnPlan;
  /** Columns to read: only what names, places and dates come from. */
  select: string;
}

/** Null when the table is missing or has no id (a record can't be linked without one). */
async function tablePlan(collection: IndexableCollection): Promise<TablePlan | null> {
  if (!collection.table_name) return null;
  const columns = await getColumnTypes(collection.table_name).catch(() => null);
  if (!columns?.has('id')) return null;
  const plan = planColumns([...columns.keys()], collection.title_columns);
  const read = new Set(['id', ...plan.all]);
  if (collection.discriminator_column && columns.has(collection.discriminator_column)) read.add(collection.discriminator_column);
  return { plan, select: [...read].map(quoted).join(',') };
}

async function insertPeople(supabase: SupabaseClient, people: IndexedPerson[]): Promise<void> {
  for (let i = 0; i < people.length; i += INSERT_BATCH) {
    const { error } = await supabase.from(PEOPLE_TABLE).insert(people.slice(i, i + INSERT_BATCH));
    if (error) throw new Error(`Couldn't write to the people index: ${error.message}`);
  }
}

export interface ChunkResult {
  /** Records read in this chunk. */
  read: number;
  people: number;
  /** Where the next chunk starts, or null when the collection is finished. */
  next: number | null;
}

/**
 * Index one stretch of a collection's records. Starting at 0 clears the
 * collection's old rows first, so running it to the end is a clean rebuild.
 */
export async function indexCollectionChunk(
  supabase: SupabaseClient,
  collection: IndexableCollection,
  offset: number,
  size = 1000,
): Promise<ChunkResult> {
  const table = await tablePlan(collection);
  if (!table) return { read: 0, people: 0, next: null };

  if (offset === 0) {
    const { error } = await supabase.from(PEOPLE_TABLE).delete().eq('collection_id', collection.id);
    if (error) throw new Error(`Couldn't clear the people index: ${error.message}`);
  }

  let query = supabase.from(collection.table_name!).select(table.select).order('id').range(offset, offset + size - 1);
  if (collection.discriminator_column && collection.discriminator_value) {
    query = query.ilike(collection.discriminator_column, collection.discriminator_value);
  }
  const { data, error } = await query;
  if (error) throw new Error(`Couldn't read ${collection.table_name}: ${error.message}`);

  const records = (data ?? []) as unknown as Record<string, unknown>[];
  const people = records.flatMap((record) => extractPeople(record, collection, table.plan));
  await insertPeople(supabase, people);
  if (people.length > 0) resetIndexReady();

  return { read: records.length, people: people.length, next: records.length < size ? null : offset + size };
}

/** Rebuild a whole collection's index rows. */
export async function reindexCollection(supabase: SupabaseClient, collection: IndexableCollection): Promise<number> {
  let people = 0;
  for (let offset: number | null = 0; offset !== null; ) {
    const chunk: ChunkResult = await indexCollectionChunk(supabase, collection, offset);
    people += chunk.people;
    offset = chunk.next;
  }
  // New records may connect to ones matched earlier, so let those be matched again.
  if (collection.table_name) await supabase.from('record_match_runs').delete().eq('table_name', collection.table_name);
  return people;
}

async function collectionsOn(supabase: SupabaseClient, tableName: string): Promise<IndexableCollection[]> {
  const { data } = await supabase.from('collections').select(INDEXABLE_COLUMNS).eq('table_name', tableName);
  return (data ?? []) as IndexableCollection[];
}

/** Rebuild every collection stored in one table (several tabs can share a table). */
export async function reindexTable(supabase: SupabaseClient, tableName: string): Promise<void> {
  for (const collection of await collectionsOn(supabase, tableName)) await reindexCollection(supabase, collection);
}

/** The collection a row belongs to when tabs share a table. */
function collectionOfRow<T extends IndexableCollection>(collections: T[], row: Record<string, unknown>): T | null {
  const tagged = collections.find(
    (c) =>
      c.discriminator_column &&
      c.discriminator_value &&
      String(row[c.discriminator_column] ?? '').toLowerCase() === c.discriminator_value.toLowerCase(),
  );
  return tagged ?? collections.find((c) => !c.discriminator_column) ?? null;
}

/** Drop what the index and the matcher hold about these records. */
async function forgetRecords(supabase: SupabaseClient, tableName: string, ids: string[], keepDecided: boolean) {
  for (let i = 0; i < ids.length; i += ID_BATCH) {
    const chunk = ids.slice(i, i + ID_BATCH);
    await supabase.from(PEOPLE_TABLE).delete().eq('table_name', tableName).in('record_id', chunk);
    await supabase.from('record_match_runs').delete().eq('table_name', tableName).in('record_id', chunk);
    for (const side of ['a', 'b'] as const) {
      let matches = supabase.from('record_matches').delete().eq(`${side}_table`, tableName).in(`${side}_record_id`, chunk);
      // An edited record keeps the links an admin has ruled on.
      if (keepDecided) matches = matches.eq('status', 'auto');
      await matches;
    }
  }
}

/**
 * Re-read these records into the index after they were added or edited. Their
 * automatic matches are dropped so they are worked out again from the new text.
 */
export async function indexRecords(supabase: SupabaseClient, tableName: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const collections = await collectionsOn(supabase, tableName);
  if (collections.length === 0) return;

  await forgetRecords(supabase, tableName, ids, true);

  const plans = new Map<string, TablePlan | null>();
  for (const c of collections) plans.set(c.id, await tablePlan(c));
  const select = [...new Set([...plans.values()].flatMap((p) => (p ? p.select.split(',') : [])))].join(',');
  if (!select) return;

  for (let i = 0; i < ids.length; i += ID_BATCH) {
    const { data, error } = await supabase.from(tableName).select(select).in('id', ids.slice(i, i + ID_BATCH));
    if (error) throw new Error(`Couldn't read ${tableName}: ${error.message}`);
    const people: IndexedPerson[] = [];
    for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
      const collection = collectionOfRow(collections, row);
      const plan = collection ? plans.get(collection.id) : null;
      if (collection && plan) people.push(...extractPeople(row, collection, plan.plan));
    }
    await insertPeople(supabase, people);
  }
}

/** Remove deleted records from the index, along with every match that involved them. */
export async function removeRecords(supabase: SupabaseClient, tableName: string, ids: string[]): Promise<void> {
  await forgetRecords(supabase, tableName, ids, false);
}

/** Remove a whole collection's records (its "delete all"), by collection. */
export async function removeCollectionRecords(supabase: SupabaseClient, collectionId: string): Promise<void> {
  await supabase.from(PEOPLE_TABLE).delete().eq('collection_id', collectionId);
  await supabase.from('record_matches').delete().eq('a_collection_id', collectionId);
  await supabase.from('record_matches').delete().eq('b_collection_id', collectionId);
}

/**
 * Run an index update that follows a successful write. The write has already
 * happened, so a failure here is logged, not returned: the Index tab shows any
 * collection left out of step and rebuilds it.
 */
export async function syncQuietly(label: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (!isMissingTable(error as { code?: string; message?: string })) console.error(`[people-index] ${label} failed`, error);
  }
}
