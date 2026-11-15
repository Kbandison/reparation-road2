import type { SupabaseClient } from '@supabase/supabase-js';
import { searchKey } from './keys';

// Server-only. Who else is researching a record or a search, and what the
// people who opened a record also opened. Read with the service-role client;
// every caller checks membership first (see /api/research/community).

export interface Researcher {
  handle: string | null;
  name: string;
  avatarUrl: string | null;
}

export interface AlsoViewed {
  name: string;
  collectionSlug: string;
  collectionName: string;
  url: string;
  viewers: number;
}

export interface DiscussionLink {
  title: string;
  url: string;
}

export interface Community {
  /** Other members who researched this, whether or not they can be named here. */
  count: number;
  researchers: Researcher[];
  alsoViewed: AlsoViewed[];
  discussions: DiscussionLink[];
}

/**
 * What the "others researching this" panel is sent.
 *  - off: the feature isn't switched on yet
 *  - members: a membership is needed
 *  - private: the viewer has hidden their own activity, so doesn't see others'
 */
export type CommunityResponse = { status: 'off' } | { status: 'members' } | { status: 'private' } | ({ status: 'ok' } & Community);

export const EMPTY_COMMUNITY: Community = { count: 0, researchers: [], alsoViewed: [], discussions: [] };

const MAX_NAMED = 12;

/**
 * When members began seeing each other's research activity, or null while the
 * feature is off. Nothing from before this moment is ever shown.
 */
export async function sharingStart(admin: SupabaseClient): Promise<string | null> {
  const { data } = await admin.from('app_settings').select('value').eq('key', 'research_sharing_start').maybeSingle();
  return typeof data?.value === 'string' ? data.value : null;
}

interface ActivityTarget {
  type: 'record' | 'search';
  /** A record is tracked under its slug or its id, whichever the page had. */
  slugs: string[];
  collectionSlug?: string;
}

/** Members (other than the viewer) with this activity since sharing began, who allow being seen. */
async function researchersOf(
  admin: SupabaseClient,
  target: ActivityTarget,
  since: string,
  viewerId: string,
): Promise<{ count: number; researchers: Researcher[] }> {
  let query = admin
    .from('user_activity')
    .select('user_id, occurred_at')
    .eq('type', target.type)
    .in('target_slug', target.slugs)
    .gte('occurred_at', since)
    .neq('user_id', viewerId)
    .order('occurred_at', { ascending: false })
    .limit(200);
  if (target.collectionSlug) query = query.eq('collection_slug', target.collectionSlug);
  const { data } = await query;
  const userIds = [...new Set((data ?? []).map((r) => r.user_id as string))];
  if (userIds.length === 0) return { count: 0, researchers: [] };

  const { data: profiles } = await admin
    .from('profiles')
    .select('id, handle, display_name, first_name, avatar_url')
    .in('id', userIds)
    .eq('research_sharing_enabled', true);
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  // Most recent first, as the activity came back.
  const visible = userIds.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
  return {
    count: visible.length,
    researchers: visible.slice(0, MAX_NAMED).map((p) => ({
      handle: p.handle,
      name: p.display_name || p.first_name || (p.handle ? `@${p.handle}` : 'A member'),
      avatarUrl: p.avatar_url,
    })),
  };
}

/** Forum threads that have this record attached. */
async function discussionsOf(admin: SupabaseClient, collectionSlug: string, slugs: string[]): Promise<DiscussionLink[]> {
  const found = await Promise.all(
    slugs.map((record_id) =>
      admin
        .from('forum_threads')
        .select('title, slug')
        .contains('attached_record', { collection_slug: collectionSlug, record_id })
        .order('created_at', { ascending: false })
        .limit(5),
    ),
  );
  const seen = new Set<string>();
  const out: DiscussionLink[] = [];
  for (const { data } of found) {
    for (const t of data ?? []) {
      if (seen.has(t.slug)) continue;
      seen.add(t.slug);
      out.push({ title: t.title, url: `/forum/thread/${t.slug}` });
    }
  }
  return out.slice(0, 5);
}

export async function recordCommunity(
  admin: SupabaseClient,
  collectionSlug: string,
  slugs: string[],
  since: string,
  viewerId: string,
): Promise<Community> {
  const [people, coViewed, discussions, { data: collections }] = await Promise.all([
    researchersOf(admin, { type: 'record', slugs, collectionSlug }, since, viewerId),
    admin.rpc('co_viewed_records', { p_collection_slug: collectionSlug, p_target_slugs: slugs, p_since: since, p_limit: 6 }),
    discussionsOf(admin, collectionSlug, slugs),
    admin.from('collections').select('slug, name').eq('is_published', true),
  ]);
  const names = new Map((collections ?? []).map((c) => [c.slug as string, c.name as string]));

  const alsoViewed: AlsoViewed[] = [];
  for (const row of (coViewed.data ?? []) as { collection_slug: string; target_slug: string; target_name: string | null; viewers: number }[]) {
    const collectionName = names.get(row.collection_slug);
    // The collection was unpublished or renamed since.
    if (!collectionName) continue;
    alsoViewed.push({
      name: row.target_name || 'Record',
      collectionSlug: row.collection_slug,
      collectionName,
      url: `/collection/${row.collection_slug}?record=${encodeURIComponent(row.target_slug)}`,
      viewers: Number(row.viewers),
    });
  }
  return { ...people, alsoViewed, discussions };
}

export async function searchCommunity(admin: SupabaseClient, query: string, since: string, viewerId: string): Promise<Community> {
  const people = await researchersOf(admin, { type: 'search', slugs: [searchKey(query)] }, since, viewerId);
  return { ...EMPTY_COMMUNITY, ...people };
}

/** How many members opened both of two records: a sign the pair belongs together. */
export async function openedTogether(
  admin: SupabaseClient,
  a: { collectionSlug: string; slugs: string[] },
  b: { collectionSlug: string; slugs: string[] },
): Promise<number> {
  const viewers = async (r: { collectionSlug: string; slugs: string[] }) => {
    const { data } = await admin
      .from('user_activity')
      .select('user_id')
      .eq('type', 'record')
      .eq('collection_slug', r.collectionSlug)
      .in('target_slug', r.slugs)
      .limit(500);
    return new Set((data ?? []).map((row) => row.user_id as string));
  };
  const [first, second] = await Promise.all([viewers(a), viewers(b)]);
  let both = 0;
  for (const id of first) if (second.has(id)) both++;
  return both;
}
