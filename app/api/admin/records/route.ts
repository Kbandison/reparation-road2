import { after, NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { matchRecord } from '@/lib/people-index/matches';
import {
  indexRecords,
  reindexTable,
  removeCollectionRecords,
  removeRecords,
  syncQuietly,
} from '@/lib/people-index/sync';

// A whole-collection edit re-reads every record into the people index afterwards.
export const maxDuration = 300;

// Related Records are matched through the people index, so every change to a
// record is followed by the matching change there, after the response is sent.

/** Records that were added or edited: index them again and redo their matches. */
function reindexAfter(supabase: SupabaseClient, tableName: string, ids: string[]) {
  after(() =>
    syncQuietly(`reindex ${tableName}`, async () => {
      await indexRecords(supabase, tableName, ids);
      // A few edited records are rematched now; a large batch is rematched as each is next opened.
      if (ids.length <= 25) for (const id of ids) await matchRecord(supabase, { table_name: tableName, record_id: id });
    }),
  );
}

/** A whole collection's records were deleted: drop them from the index. */
function forgetCollectionAfter(
  supabase: SupabaseClient,
  tableName: string,
  discriminatorColumn?: string,
  discriminatorValue?: string,
) {
  after(() =>
    syncQuietly(`forget ${tableName}`, async () => {
      const { data } = await supabase
        .from('collections')
        .select('id, discriminator_column, discriminator_value')
        .eq('table_name', tableName);
      const emptied = (data ?? []).filter((c) =>
        discriminatorColumn && discriminatorValue
          ? c.discriminator_column === discriminatorColumn &&
            String(c.discriminator_value ?? '').toLowerCase() === discriminatorValue.toLowerCase()
          : true,
      );
      for (const c of emptied) await removeCollectionRecords(supabase, c.id);
    }),
  );
}

async function verifyAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();
  if (profile?.role !== 'admin') return null;
  return user;
}

// POST - create a new record
export async function POST(request: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { tableName, payload } = await request.json();
  if (!tableName || !payload) return NextResponse.json({ error: 'tableName and payload are required' }, { status: 400 });

  const supabase = createAdminClient();
  const { data, error } = await supabase.from(tableName).insert(payload).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  if (data?.id !== undefined && data?.id !== null) reindexAfter(supabase, tableName, [String(data.id)]);
  return NextResponse.json({ success: true, record: data });
}

// PATCH - update an existing record
export async function PATCH(request: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { tableName, id, ids, all, payload, discriminatorColumn, discriminatorValue } =
    await request.json();
  if (!tableName || !payload || typeof payload !== 'object') {
    return NextResponse.json({ error: 'tableName and payload are required' }, { status: 400 });
  }

  const supabase = createAdminClient();

  // Single-record update.
  if (id) {
    const { error } = await supabase.from(tableName).update(payload).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    reindexAfter(supabase, tableName, [String(id)]);
    return NextResponse.json({ success: true, updated: 1 });
  }

  // Bulk update of an explicit set of ids — batched so the request URL stays
  // within PostgREST limits for large selections.
  if (Array.isArray(ids) && ids.length > 0) {
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const { error } = await supabase.from(tableName).update(payload).in('id', chunk);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }
    reindexAfter(supabase, tableName, ids.map(String));
    return NextResponse.json({ success: true, updated: ids.length });
  }

  // Bulk update of an entire collection. PostgREST refuses an unfiltered
  // UPDATE, so scope by the discriminator when present, else an always-true
  // filter (id is never null) to cover the whole table.
  if (all) {
    let query = supabase.from(tableName).update(payload);
    query = discriminatorColumn && discriminatorValue
      ? query.ilike(discriminatorColumn, discriminatorValue)
      : query.not('id', 'is', null);
    const { error } = await query;
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    after(() => syncQuietly(`reindex ${tableName}`, () => reindexTable(supabase, tableName)));
    return NextResponse.json({ success: true, updated: 'all' });
  }

  return NextResponse.json({ error: 'id, ids, or all is required' }, { status: 400 });
}

// DELETE - delete one record, a set of records, or an entire collection
export async function DELETE(request: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { tableName, id, ids, all, discriminatorColumn, discriminatorValue } =
    await request.json();
  if (!tableName) return NextResponse.json({ error: 'tableName is required' }, { status: 400 });

  const supabase = createAdminClient();

  // Single-record delete.
  if (id) {
    const { error } = await supabase.from(tableName).delete().eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    after(() => syncQuietly(`remove from ${tableName}`, () => removeRecords(supabase, tableName, [String(id)])));
    return NextResponse.json({ success: true, deleted: 1 });
  }

  // Bulk delete of an explicit set of ids — batched so the request URL stays
  // within PostgREST limits for large selections.
  if (Array.isArray(ids) && ids.length > 0) {
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const { error } = await supabase.from(tableName).delete().in('id', chunk);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }
    after(() => syncQuietly(`remove from ${tableName}`, () => removeRecords(supabase, tableName, ids.map(String))));
    return NextResponse.json({ success: true, deleted: ids.length });
  }

  // Delete an entire collection. PostgREST refuses an unfiltered DELETE, so
  // scope by the discriminator when present, else an always-true filter
  // (id is never null) to cover the whole table.
  if (all) {
    let query = supabase.from(tableName).delete();
    query = discriminatorColumn && discriminatorValue
      ? query.ilike(discriminatorColumn, discriminatorValue)
      : query.not('id', 'is', null);
    const { error } = await query;
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    forgetCollectionAfter(supabase, tableName, discriminatorColumn, discriminatorValue);
    return NextResponse.json({ success: true, deleted: 'all' });
  }

  return NextResponse.json({ error: 'id, ids, or all is required' }, { status: 400 });
}
