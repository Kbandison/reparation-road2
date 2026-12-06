import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchema, MIGRATION_NEEDED } from '@/lib/ai/client';
import { accountLevel, assistantAllowance, visitorAllowance } from '@/lib/ai/limits';
import { visitorAllowanceView } from '@/lib/assistant/visitor';
import { requestIp } from '@/lib/newsletter';
import type { AllowanceView } from '@/lib/assistant/types';

// GET — how many assistant questions this person (or visitor) has used, and their caps.
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  // A visitor's allowance is counted against their IP address.
  if (!user) {
    const allowance = await visitorAllowance(createAdminClient(), requestIp(request) || 'unknown');
    return NextResponse.json(visitorAllowanceView(allowance));
  }

  const { data: profile } = await supabase.from('profiles').select('role, subscription_status').eq('id', user.id).single();
  try {
    const allowance = await assistantAllowance(createAdminClient(), user.id, accountLevel(profile));
    const body: AllowanceView = { level: allowance.level, caps: allowance.caps, usedToday: allowance.usedToday, usedMonth: allowance.usedMonth };
    return NextResponse.json(body);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (isMissingSchema(message)) return NextResponse.json({ error: MIGRATION_NEEDED }, { status: 503 });
    console.error('[assistant] usage failed', message);
    return NextResponse.json({ error: 'Could not read usage' }, { status: 500 });
  }
}
