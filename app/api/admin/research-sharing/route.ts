import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { sharingStart } from '@/lib/research/community';

// The site-wide switch for showing members who else researched a record or
// search. Turning it on stamps the moment: only activity from then on is shown,
// so it should go on the day the privacy page says so.

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  return NextResponse.json({ start: await sharingStart(createAdminClient()) });
}

export async function POST(request: NextRequest) {
  const adminId = await requireAdmin();
  if (!adminId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { enabled } = (await request.json().catch(() => ({}))) as { enabled?: unknown };
  if (typeof enabled !== 'boolean') return NextResponse.json({ error: 'enabled must be true or false' }, { status: 400 });

  const admin = createAdminClient();
  const start = enabled ? new Date().toISOString() : null;
  const { error } = await admin
    .from('app_settings')
    .upsert({ key: 'research_sharing_start', value: start, updated_by: adminId, updated_at: new Date().toISOString() });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ start });
}
