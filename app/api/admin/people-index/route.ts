import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingTable } from '@/lib/people-index/store';
import { INDEXABLE_COLUMNS, indexCollectionChunk, type IndexableCollection } from '@/lib/people-index/sync';

export const maxDuration = 300;

const SETUP_MESSAGE = 'Run related_records_people_index.sql in the Supabase SQL editor first.';

// GET - how much of each collection is in the people index.
export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const supabase = createAdminClient();

  const [{ data: collections, error }, stats] = await Promise.all([
    supabase
      .from('collections')
      .select('id, name, slug, table_name, record_count, is_published')
      .not('table_name', 'is', null)
      .order('name'),
    supabase.rpc('archive_people_stats'),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  // No stats function means the SQL hasn't been run.
  if (stats.error) return NextResponse.json({ installed: false, message: SETUP_MESSAGE, collections: [] });

  const byCollection = new Map(
    ((stats.data ?? []) as { collection_id: string; people: number; records: number }[]).map((s) => [s.collection_id, s]),
  );
  return NextResponse.json({
    installed: true,
    collections: (collections ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      published: c.is_published,
      records: c.record_count ?? 0,
      indexedRecords: Number(byCollection.get(c.id)?.records ?? 0),
      people: Number(byCollection.get(c.id)?.people ?? 0),
    })),
  });
}

// POST - index one stretch of one collection. The page calls it repeatedly
// until `next` comes back null, so a 40,000-record collection is read a
// thousand records at a time and never in one long request.
export async function POST(request: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { collectionId, offset } = (await request.json().catch(() => ({}))) as { collectionId?: string; offset?: number };
  if (!collectionId || !Number.isInteger(offset) || (offset as number) < 0) {
    return NextResponse.json({ error: 'collectionId and a whole-number offset are required' }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: collection } = await supabase
    .from('collections')
    .select(INDEXABLE_COLUMNS)
    .eq('id', collectionId)
    .maybeSingle();
  if (!collection) return NextResponse.json({ error: 'No such collection' }, { status: 404 });

  try {
    const chunk = await indexCollectionChunk(supabase, collection as IndexableCollection, offset as number);
    // The collection is finished: its records can be matched afresh.
    if (chunk.next === null && collection.table_name) {
      await supabase.from('record_match_runs').delete().eq('table_name', collection.table_name);
    }
    return NextResponse.json(chunk);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Indexing failed';
    return NextResponse.json(
      { error: isMissingTable({ message }) ? SETUP_MESSAGE : message },
      { status: 500 },
    );
  }
}
