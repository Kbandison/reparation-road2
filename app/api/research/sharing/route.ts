import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// A member's own choice: whether other members can see what they research.

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });

  const { data, error } = await supabase.from('profiles').select('research_sharing_enabled').eq('id', user.id).single();
  // The column arrives with research_community_migration.sql.
  if (error) return NextResponse.json({ available: false, enabled: true });
  return NextResponse.json({ available: true, enabled: data.research_sharing_enabled !== false });
}

export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });

  const { enabled } = (await request.json().catch(() => ({}))) as { enabled?: unknown };
  if (typeof enabled !== 'boolean') return NextResponse.json({ error: 'enabled must be true or false' }, { status: 400 });

  const { error } = await supabase.from('profiles').update({ research_sharing_enabled: enabled }).eq('id', user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ available: true, enabled });
}
