import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { loadRelatedRecords, type Viewer } from '@/lib/people-index/related';
import type { Collection, RelatedRecordsResponse } from '@/lib/types';

const RECORD_ID = /^[A-Za-z0-9-]{1,64}$/;

const EMPTY: RelatedRecordsResponse = { curated: [], matches: [], canFlag: false };

/** Who is asking: membership decides which collections' records may be named, admins also see "possible" matches. */
async function getViewer(): Promise<Viewer> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { signedIn: false, member: false, isAdmin: false };

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, subscription_status')
    .eq('id', user.id)
    .single();
  return {
    signedIn: true,
    member: profile?.subscription_status === 'paid' || profile?.subscription_status === 'donor',
    isAdmin: profile?.role === 'admin',
  };
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const recordId = searchParams.get('recordId');
  const collectionSlug = searchParams.get('collectionSlug');

  if (!recordId || !collectionSlug) {
    return NextResponse.json({ error: 'recordId and collectionSlug are required' }, { status: 400 });
  }
  // Record ids are uuids or whole numbers; the id goes into a filter string.
  if (!RECORD_ID.test(recordId)) return NextResponse.json(EMPTY);

  const supabase = createAdminClient();
  // The table comes from the collection, never from the request.
  const { data: collection } = await supabase
    .from('collections')
    .select('*')
    .eq('slug', collectionSlug)
    .eq('is_published', true)
    .maybeSingle();
  if (!collection?.table_name) return NextResponse.json(EMPTY);

  try {
    return NextResponse.json(await loadRelatedRecords(supabase, collection as Collection, recordId, await getViewer()));
  } catch (error) {
    console.error('[related-records] failed', error);
    return NextResponse.json({ error: "Couldn't load related records" }, { status: 500 });
  }
}
