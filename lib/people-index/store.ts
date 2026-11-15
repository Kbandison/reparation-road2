import type { SupabaseClient } from '@supabase/supabase-js';
import type { PeopleLookup } from './match';
import type { IndexedPerson, RecordRef } from './types';

// Server-only: every call here uses the service-role client.

export const PEOPLE_TABLE = 'archive_people';

const COLUMNS =
  'collection_id,table_name,record_id,person_no,role,source_column,full_name,given,given_key,surname,surname_key,surname_sx,state,county,locality,year';

/** PostgREST's "no such table": related_records_people_index.sql hasn't been run. */
export function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  return Boolean(error && (error.code === 'PGRST205' || error.code === '42P01' || /schema cache|does not exist/i.test(error.message ?? '')));
}

const READY_FOR_MS = 60_000;
let ready: { at: number; value: boolean } | null = null;

/**
 * Whether the index exists and has people in it. Checked at most once a
 * minute: it gates every Related Records read.
 */
export async function indexReady(supabase: SupabaseClient): Promise<boolean> {
  if (ready && Date.now() - ready.at < READY_FOR_MS) return ready.value;
  const { data, error } = await supabase.from(PEOPLE_TABLE).select('id').limit(1);
  const value = !error && (data?.length ?? 0) > 0;
  ready = { at: Date.now(), value };
  return value;
}

/** Forget the cached answer, after the index is first built. */
export function resetIndexReady() {
  ready = null;
}

function rows(data: unknown): IndexedPerson[] {
  return (data as IndexedPerson[] | null) ?? [];
}

/** The matcher's reads, against archive_people. */
export function peopleLookup(supabase: SupabaseClient): PeopleLookup {
  return {
    async bySurname(surnameKey, limit) {
      const { data, count } = await supabase
        .from(PEOPLE_TABLE)
        .select(COLUMNS, { count: 'exact' })
        .eq('surname_key', surnameKey)
        .limit(limit);
      return { rows: rows(data), total: count ?? rows(data).length };
    },
    async byName(surnameKey, givenKeys) {
      const { data } = await supabase
        .from(PEOPLE_TABLE)
        .select(COLUMNS)
        .eq('surname_key', surnameKey)
        .in('given_key', givenKeys)
        .limit(200);
      return rows(data);
    },
    async bySurnameSound(soundex, givenKeys) {
      const { data } = await supabase
        .from(PEOPLE_TABLE)
        .select(COLUMNS)
        .eq('surname_sx', soundex)
        .in('given_key', givenKeys)
        .limit(200);
      return rows(data);
    },
    async byRecords(refs) {
      const byTable = new Map<string, string[]>();
      for (const ref of refs) {
        const ids = byTable.get(ref.table_name);
        if (ids) ids.push(ref.record_id);
        else byTable.set(ref.table_name, [ref.record_id]);
      }
      const results = await Promise.all(
        [...byTable].map(async ([table, ids]) => {
          const { data } = await supabase
            .from(PEOPLE_TABLE)
            .select(COLUMNS)
            .eq('table_name', table)
            .in('record_id', [...new Set(ids)]);
          return rows(data);
        }),
      );
      return results.flat();
    },
  };
}

/** The people one record names, as the index has them. */
export async function peopleOf(supabase: SupabaseClient, ref: RecordRef): Promise<IndexedPerson[]> {
  const { data } = await supabase
    .from(PEOPLE_TABLE)
    .select(COLUMNS)
    .eq('table_name', ref.table_name)
    .eq('record_id', ref.record_id)
    .order('person_no');
  return rows(data);
}
