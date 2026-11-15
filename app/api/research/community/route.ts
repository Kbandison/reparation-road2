import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import {
  EMPTY_COMMUNITY,
  recordCommunity,
  searchCommunity,
  sharingStart,
  type Community,
  type CommunityResponse,
} from '@/lib/research/community';
import { MIN_SEARCH_LENGTH } from '@/lib/research/keys';

const SLUG = /^[\w\-./()%' ,&]{1,300}$/;

// GET ?type=record&collection=<slug>&record=<slug>&id=<id>  |  ?type=search&q=<query>
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ status: 'members' } satisfies CommunityResponse);

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, subscription_status, research_sharing_enabled')
    .eq('id', user.id)
    .single();
  const member = profile?.role === 'admin' || profile?.subscription_status === 'paid' || profile?.subscription_status === 'donor';
  if (!member) return NextResponse.json({ status: 'members' } satisfies CommunityResponse);

  const admin = createAdminClient();
  const since = await sharingStart(admin);
  if (!since) return NextResponse.json({ status: 'off' } satisfies CommunityResponse);
  // Seeing who else is researching something is for members who can be seen themselves.
  if (profile?.research_sharing_enabled === false) return NextResponse.json({ status: 'private' } satisfies CommunityResponse);

  const { searchParams } = new URL(request.url);
  let community: Community = EMPTY_COMMUNITY;
  if (searchParams.get('type') === 'search') {
    const q = (searchParams.get('q') ?? '').trim();
    if (q.length >= MIN_SEARCH_LENGTH) community = await searchCommunity(admin, q, since, user.id);
  } else {
    const collection = searchParams.get('collection') ?? '';
    const slugs = [...new Set([searchParams.get('record'), searchParams.get('id')].filter((s): s is string => !!s && SLUG.test(s)))];
    if (!SLUG.test(collection) || slugs.length === 0) {
      return NextResponse.json({ error: 'collection and record are required' }, { status: 400 });
    }
    community = await recordCommunity(admin, collection, slugs, since, user.id);
  }
  return NextResponse.json({ status: 'ok', ...community } satisfies CommunityResponse);
}
