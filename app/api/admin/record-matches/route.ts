import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  loadReviewQueue,
  matchNextRecords,
  qualityReport,
  REVIEW_PAGE_SIZE,
  type ReviewFilter,
} from '@/lib/people-index/review';
import { isMissingTable } from '@/lib/people-index/store';

export const maxDuration = 300;

const FILTERS: ReviewFilter[] = ['review', 'flagged', 'strong', 'likely', 'possible', 'confirmed', 'rejected'];
const DECISIONS = ['confirmed', 'rejected', 'auto'] as const;

function failure(err: unknown) {
  const message = err instanceof Error ? err.message : 'Something went wrong';
  if (isMissingTable({ message })) {
    return NextResponse.json({ installed: false, error: 'Run related_records_people_index.sql in the Supabase SQL editor first.' }, { status: 409 });
  }
  return NextResponse.json({ error: message }, { status: 500 });
}

// GET - a page of the review queue, or (?action=quality) the matcher's score
// against links people have made by hand.
export async function GET(request: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const { searchParams } = new URL(request.url);
  const supabase = createAdminClient();

  try {
    if (searchParams.get('action') === 'quality') return NextResponse.json(await qualityReport(supabase));

    const filter = FILTERS.find((f) => f === searchParams.get('filter')) ?? 'review';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const queue = await loadReviewQueue(supabase, filter, page, searchParams.get('scope') !== 'all');
    return NextResponse.json({ ...queue, page, pageSize: REVIEW_PAGE_SIZE });
  } catch (err) {
    return failure(err);
  }
}

// PATCH - confirm or reject a match, or put a decided one back in the queue.
export async function PATCH(request: NextRequest) {
  const adminId = await requireAdmin();
  if (!adminId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id, status } = (await request.json().catch(() => ({}))) as { id?: string; status?: string };
  const decision = DECISIONS.find((d) => d === status);
  if (!id || !decision) return NextResponse.json({ error: 'id and a status of confirmed, rejected or auto are required' }, { status: 400 });

  const supabase = createAdminClient();
  const decided = decision !== 'auto';
  const { error } = await supabase
    .from('record_matches')
    .update({
      status: decision,
      reviewed_by: decided ? adminId : null,
      reviewed_at: decided ? new Date().toISOString() : null,
      // A decision answers the reports that asked for one.
      ...(decided && { flag_count: 0 }),
    })
    .eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (decided) await supabase.from('record_match_flags').delete().eq('match_id', id);

  return NextResponse.json({ success: true });
}

// POST - match the next batch of one collection's records, so their matches
// reach the queue without each record being opened first. The page calls it
// until `next` comes back null.
export async function POST(request: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { collectionId, after } = (await request.json().catch(() => ({}))) as { collectionId?: string; after?: string | null };
  if (!collectionId) return NextResponse.json({ error: 'collectionId is required' }, { status: 400 });

  try {
    return NextResponse.json(await matchNextRecords(createAdminClient(), collectionId, after ?? null));
  } catch (err) {
    return failure(err);
  }
}
