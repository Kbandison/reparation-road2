import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const ALLOWED_TYPES = new Set(['collection', 'subcollection', 'record', 'search']);

// POST — mirror a client-side activity event into the user_activity table so
// the assistant has server-readable signal for personalized suggestions.
// The unique constraint on (user_id, type, target_slug) collapses repeats —
// each unique target keeps a single row whose occurred_at is bumped.
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    // Anonymous visitors aren't tracked — quietly noop rather than error.
    return NextResponse.json({ success: false, anonymous: true });
  }

  let body: {
    type?: string;
    target_slug?: string;
    target_name?: string | null;
    collection_slug?: string | null;
    parent_slug?: string | null;
    /** Reading time since the last report, in seconds. Absent or 0 = a new view. */
    seconds?: number;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  if (!body.type || !body.target_slug) {
    return NextResponse.json(
      { error: 'type and target_slug are required' },
      { status: 400 },
    );
  }
  if (!ALLOWED_TYPES.has(body.type)) {
    return NextResponse.json({ error: 'invalid type' }, { status: 400 });
  }

  const seconds = Number.isFinite(body.seconds) ? Math.max(0, Math.round(body.seconds as number)) : 0;
  const row = {
    type: body.type,
    target_slug: body.target_slug.slice(0, 300),
    target_name: body.target_name?.slice(0, 300) ?? null,
    collection_slug: body.collection_slug ?? null,
    parent_slug: body.parent_slug ?? null,
  };

  // track_activity counts views and reading time (research_community_migration.sql).
  let { error } = await supabase.rpc('track_activity', {
    p_type: row.type,
    p_target_slug: row.target_slug,
    p_target_name: row.target_name,
    p_collection_slug: row.collection_slug,
    p_parent_slug: row.parent_slug,
    p_seconds: seconds,
  });
  // Before that SQL is run there is no such function: keep "last seen" as it was.
  if (error && (error.code === 'PGRST202' || error.code === '42883') && seconds === 0) {
    ({ error } = await supabase.from('user_activity').upsert(
      { user_id: user.id, ...row, occurred_at: new Date().toISOString() },
      { onConflict: 'user_id,type,target_slug' },
    ));
  }
  if (error) {
    // user_activity table may not exist yet (SQL not run) — don't break tracking.
    if (error.code === '42P01') {
      return NextResponse.json({ success: false, missingTable: true });
    }
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}
