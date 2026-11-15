'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, ExternalLink, Flag, Loader2, RotateCcw, Users, X } from 'lucide-react';
import type { ReviewFilter, ReviewMatch, ReviewRecord } from '@/lib/people-index/review';

const FILTERS: { id: ReviewFilter; label: string }[] = [
  { id: 'review', label: 'Needs review' },
  { id: 'flagged', label: 'Reported' },
  { id: 'strong', label: 'Strong' },
  { id: 'likely', label: 'Likely' },
  { id: 'possible', label: 'Possible' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'rejected', label: 'Rejected' },
];

const TIER_STYLE: Record<ReviewMatch['tier'], string> = {
  strong: 'bg-brand-gold/10 text-brand-gold',
  likely: 'bg-brand-sage/10 text-brand-sage',
  possible: 'bg-brand-muted/10 text-brand-muted',
};

interface QueueState {
  matches: ReviewMatch[];
  count: number;
  pageSize: number;
}

/**
 * The matcher's links, two records side by side, for an admin to confirm or
 * reject. A confirmed link shows as "Verified"; a rejected one never shows again.
 */
export function MatchReviewQueue() {
  const [filter, setFilter] = useState<ReviewFilter>('review');
  const [withinCollection, setWithinCollection] = useState(false);
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setQueue(null);
    setError(null);
    const params = new URLSearchParams({ filter, page: String(page) });
    if (withinCollection) params.set('scope', 'all');
    try {
      const res = await fetch(`/api/admin/record-matches?${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't load matches");
      setQueue(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load matches");
    }
  }, [filter, page, withinCollection]);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (id: string, status: 'confirmed' | 'rejected' | 'auto') => {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch('/api/admin/record-matches', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Couldn't save that");
      // The match has left this list; drop it without reloading the page of results.
      setQueue((q) => (q ? { ...q, matches: q.matches.filter((m) => m.id !== id), count: q.count - 1 } : q));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that");
    } finally {
      setBusy(null);
    }
  };

  const totalPages = queue ? Math.max(1, Math.ceil(queue.count / queue.pageSize)) : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => { setFilter(f.id); setPage(1); }}
            aria-pressed={filter === f.id}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
              filter === f.id
                ? 'bg-brand-gold/15 text-brand-gold'
                : 'bg-brand-card text-brand-muted hover:text-brand-cream border border-brand-gold/[0.08]'
            }`}
          >
            {f.label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs text-brand-muted cursor-pointer">
          <input
            type="checkbox"
            checked={withinCollection}
            onChange={(e) => { setWithinCollection(e.target.checked); setPage(1); }}
            className="accent-brand-gold"
          />
          Include matches within one collection
        </label>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3">
          {error}
        </p>
      )}

      {!queue && !error && (
        <div className="py-16 text-center text-brand-muted">
          <Loader2 className="w-5 h-5 animate-spin mx-auto" aria-label="Loading matches" />
        </div>
      )}

      {queue && queue.matches.length === 0 && (
        <div className="bg-brand-card border border-brand-gold/[0.08] rounded-2xl px-6 py-12 text-center">
          <p className="font-display text-lg text-brand-cream">Nothing here</p>
          <p className="text-sm text-brand-muted mt-1">
            {filter === 'review'
              ? 'Matches appear as records are opened on the site, or sooner with "Find matches" on the Index tab.'
              : 'No matches under this filter.'}
          </p>
        </div>
      )}

      {queue?.matches.map((m) => (
        <article key={m.id} className="bg-brand-card border border-brand-gold/[0.08] rounded-2xl p-4 sm:p-5">
          <header className="flex flex-wrap items-center gap-2 mb-1">
            <h3 className="font-display text-base font-semibold text-brand-cream">{m.label}</h3>
            <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-medium ${TIER_STYLE[m.tier]}`}>
              {m.tier} · {m.score}
            </span>
            {m.openedTogether > 0 && (
              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md font-medium bg-brand-sage/10 text-brand-sage">
                <Users className="w-3 h-3" aria-hidden="true" />
                Opened together by {m.openedTogether} member{m.openedTogether === 1 ? '' : 's'}
              </span>
            )}
            {m.flags > 0 && (
              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md font-medium bg-brand-burgundy/15 text-brand-burgundy-light">
                <Flag className="w-3 h-3" aria-hidden="true" />
                Reported {m.flags > 1 ? `${m.flags} times` : 'by a member'}
              </span>
            )}
          </header>
          <p className="text-xs text-brand-muted mb-4">{m.reasons.join(' · ')}</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <RecordPanel record={m.a} />
            <RecordPanel record={m.b} />
          </div>

          <div className="flex flex-wrap gap-2 mt-4">
            {m.status === 'auto' ? (
              <>
                <button
                  type="button"
                  onClick={() => decide(m.id, 'confirmed')}
                  disabled={busy === m.id}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-brand-gold text-brand-bg hover:bg-brand-gold-light transition-colors disabled:opacity-50"
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => decide(m.id, 'rejected')}
                  disabled={busy === m.id}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border border-brand-burgundy/40 text-brand-burgundy-light hover:bg-brand-burgundy/10 transition-colors disabled:opacity-50"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                  Not a match
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => decide(m.id, 'auto')}
                disabled={busy === m.id}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border border-brand-gold/[0.15] text-brand-muted hover:text-brand-cream transition-colors disabled:opacity-50"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Undo, back to review
              </button>
            )}
          </div>
        </article>
      ))}

      {queue && queue.count > queue.pageSize && (
        <div className="flex items-center justify-between text-sm text-brand-muted">
          <span>{queue.count.toLocaleString()} matches</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              aria-label="Previous page"
              className="p-2 rounded-xl border border-brand-gold/[0.08] hover:border-brand-gold/25 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span>Page {page} of {totalPages}</span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              aria-label="Next page"
              className="p-2 rounded-xl border border-brand-gold/[0.08] hover:border-brand-gold/25 disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function RecordPanel({ record }: { record: ReviewRecord }) {
  return (
    <section className="rounded-xl border border-brand-gold/[0.08] bg-brand-bg/40 p-3 sm:p-4 min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-brand-muted">{record.collectionName}</p>
      {record.url ? (
        <a
          href={record.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-cream hover:text-brand-gold transition-colors"
        >
          {record.title}
          <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" aria-label="Opens in a new tab" />
        </a>
      ) : (
        <p className="text-sm font-medium text-brand-muted">{record.title}</p>
      )}
      <p className="text-xs text-brand-sage mt-0.5">Matched on: {record.person}</p>
      <dl className="mt-3 space-y-1.5">
        {record.fields.map((f) => (
          <div key={f.label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 text-xs">
            <dt className="text-brand-muted truncate">{f.label}</dt>
            <dd className="text-brand-cream break-words">{f.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
