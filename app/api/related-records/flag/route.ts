import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST - a signed-in viewer reports a match as wrong. It stays up; the report
// moves it to the top of the admin review queue.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in to report a match' }, { status: 401 });

  const { matchId } = (await request.json().catch(() => ({}))) as { matchId?: string };
  if (!matchId || !UUID.test(matchId)) return NextResponse.json({ error: 'matchId is required' }, { status: 400 });

  const gate = await checkRateLimit(`match-flag:${user.id}`, 30, 3600);
  if (!gate.allowed) {
    return NextResponse.json({ error: 'Too many reports for now. Try again later.' }, { status: 429 });
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from('record_match_flags')
    .upsert({ match_id: matchId, user_id: user.id }, { onConflict: 'match_id,user_id', ignoreDuplicates: true });
  // 23503: no such match.
  if (error) {
    return NextResponse.json({ error: error.code === '23503' ? 'That match no longer exists' : error.message }, { status: 400 });
  }

  // Counted from the reports themselves, so a repeat report changes nothing.
  const { count } = await admin
    .from('record_match_flags')
    .select('id', { count: 'exact', head: true })
    .eq('match_id', matchId);
  await admin.from('record_matches').update({ flag_count: count ?? 1 }).eq('id', matchId);

  return NextResponse.json({ success: true });
}
