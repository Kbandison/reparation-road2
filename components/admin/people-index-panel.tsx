'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Database, Loader2, RefreshCw, Search, Square } from 'lucide-react';
import type { QualityReport } from '@/lib/people-index/review';

interface IndexedCollection {
  id: string;
  name: string;
  slug: string;
  published: boolean;
  records: number;
  indexedRecords: number;
  people: number;
}

interface Status {
  installed: boolean;
  message?: string;
  collections: IndexedCollection[];
}

// A breath between requests: this work shares the database with the live site.
const PAUSE_MS = 300;
const pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS));

/**
 * The people index behind Related Records: how much of each collection is in
 * it, buttons to (re)build it and to fill the review queue, and a check of the
 * matcher against links made by hand.
 */
export function PeopleIndexPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<{ id: string; label: string } | null>(null);
  const [quality, setQuality] = useState<QualityReport | 'loading' | null>(null);
  const stop = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/people-index');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't read the index");
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read the index");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const post = async (url: string, body: unknown) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  };

  /** Reads one collection into the index, a thousand records per request. */
  const indexOne = async (c: IndexedCollection) => {
    let people = 0;
    for (let offset: number | null = 0; offset !== null && !stop.current; ) {
      setJob({ id: c.id, label: `Indexing ${c.name}: ${offset.toLocaleString()} of ${c.records.toLocaleString()} records` });
      const chunk: { people: number; next: number | null } = await post('/api/admin/people-index', { collectionId: c.id, offset });
      people += chunk.people;
      offset = chunk.next;
      await pause();
    }
    return people;
  };

  const run = async (work: () => Promise<void>) => {
    stop.current = false;
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setJob(null);
      await load();
    }
  };

  const indexAll = () =>
    run(async () => {
      for (const c of status?.collections ?? []) {
        if (stop.current) break;
        await indexOne(c);
      }
    });

  /** Works out matches for every indexed record of a collection, so they reach the review queue. */
  const findMatches = (c: IndexedCollection) =>
    run(async () => {
      let done = 0;
      let found = 0;
      for (let after: string | null = null, first = true; (first || after !== null) && !stop.current; first = false) {
        setJob({ id: c.id, label: `Matching ${c.name}: ${done.toLocaleString()} of ${c.indexedRecords.toLocaleString()} records, ${found.toLocaleString()} matches` });
        const batch: { matched: number; found: number; next: string | null } = await post('/api/admin/record-matches', { collectionId: c.id, after });
        done += batch.matched;
        found += batch.found;
        after = batch.next;
        await pause();
      }
    });

  const checkQuality = async () => {
    setQuality('loading');
    setError(null);
    try {
      const res = await fetch('/api/admin/record-matches?action=quality');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't run the check");
      setQuality(data);
    } catch (err) {
      setQuality(null);
      setError(err instanceof Error ? err.message : "Couldn't run the check");
    }
  };

  if (!status && !error) {
    return (
      <div className="py-16 text-center text-brand-muted">
        <Loader2 className="w-5 h-5 animate-spin mx-auto" aria-label="Loading the index" />
      </div>
    );
  }

  if (status && !status.installed) {
    return (
      <div className="bg-brand-card border border-brand-gold/[0.15] rounded-2xl p-6">
        <h3 className="font-display text-lg font-semibold text-brand-cream">One-time setup needed</h3>
        <p className="text-sm text-brand-muted mt-2 max-w-2xl">
          {status.message} It adds the tables the matcher keeps people and matches in. Until then the site shows
          hand-made links only.
        </p>
      </div>
    );
  }

  const collections = status?.collections ?? [];
  const totalPeople = collections.reduce((n, c) => n + c.people, 0);
  const unindexed = collections.filter((c) => c.records > 0 && c.indexedRecords === 0).length;

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3">
          {error}
        </p>
      )}

      <section className="bg-brand-card border border-brand-gold/[0.08] rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex-1 min-w-0">
            <h3 className="font-display text-lg font-semibold text-brand-cream">People index</h3>
            <p className="text-sm text-brand-muted mt-1">
              {totalPeople.toLocaleString()} people from {collections.length} collections.
              {unindexed > 0 && ` ${unindexed} collection${unindexed === 1 ? ' has' : 's have'} records but nothing indexed.`}
              {' '}Imports and record edits keep it current; rebuild a collection if its numbers look off.
            </p>
          </div>
          {job ? (
            <button
              type="button"
              onClick={() => { stop.current = true; }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border border-brand-burgundy/40 text-brand-burgundy-light hover:bg-brand-burgundy/10 transition-colors"
            >
              <Square className="w-4 h-4" aria-hidden="true" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={indexAll}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-brand-gold text-brand-bg hover:bg-brand-gold-light transition-colors"
            >
              <Database className="w-4 h-4" aria-hidden="true" />
              {totalPeople === 0 ? 'Build index' : 'Rebuild all'}
            </button>
          )}
        </div>
        {job && (
          <p role="status" className="flex items-center gap-2 text-sm text-brand-gold mt-4">
            <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" aria-hidden="true" />
            {job.label}. Keep this tab open.
          </p>
        )}
      </section>

      <section className="bg-brand-card border border-brand-gold/[0.08] rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex-1 min-w-0">
            <h3 className="font-display text-lg font-semibold text-brand-cream">Matcher check</h3>
            <p className="text-sm text-brand-muted mt-1">
              Tries every hand-made link from both of its records and reports how many the matcher finds by itself.
            </p>
          </div>
          <button
            type="button"
            onClick={checkQuality}
            disabled={quality === 'loading'}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-brand-gold/10 text-brand-gold hover:bg-brand-gold/20 transition-colors disabled:opacity-50"
          >
            {quality === 'loading' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Search className="w-4 h-4" aria-hidden="true" />}
            Run check
          </button>
        </div>
        {quality && quality !== 'loading' && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Stat label="Known links found" value={`${quality.found} of ${quality.known}`} />
              <Stat label="Shown to the public" value={`${quality.shown} of ${quality.known}`} />
              <Stat label="Confirmed by admins" value={quality.confirmed.toLocaleString()} />
              <Stat label="Rejected by admins" value={quality.rejected.toLocaleString()} />
            </div>
            {quality.missed.length > 0 && (
              <ul className="text-xs text-brand-muted space-y-1">
                {quality.missed.map((m, i) => (
                  <li key={i}>Missed: {m.from} → {m.to}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <div className="bg-brand-card border border-brand-gold/[0.08] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-brand-gold/[0.08] text-[11px] text-brand-muted font-medium uppercase tracking-wide">
                <th className="text-left px-4 py-3">Collection</th>
                <th className="text-right px-4 py-3">Records</th>
                <th className="text-right px-4 py-3">Indexed</th>
                <th className="text-right px-4 py-3">People</th>
                <th className="text-right px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {collections.map((c) => (
                <tr key={c.id} className="border-b border-brand-gold/[0.04]">
                  <td className="px-4 py-3 text-brand-cream">
                    {c.name}
                    {!c.published && <span className="ml-2 text-[10px] text-brand-muted">unpublished</span>}
                  </td>
                  <td className="px-4 py-3 text-right text-brand-muted tabular-nums">{c.records.toLocaleString()}</td>
                  <td className={`px-4 py-3 text-right tabular-nums ${c.records > 0 && c.indexedRecords === 0 ? 'text-brand-burgundy-light' : 'text-brand-muted'}`}>
                    {c.indexedRecords.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-right text-brand-muted tabular-nums">{c.people.toLocaleString()}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => run(async () => { await indexOne(c); })}
                        disabled={!!job}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-brand-muted hover:text-brand-cream border border-brand-gold/[0.08] hover:border-brand-gold/25 transition-colors disabled:opacity-40"
                      >
                        <RefreshCw className="w-3 h-3" aria-hidden="true" />
                        Rebuild
                      </button>
                      <button
                        type="button"
                        onClick={() => findMatches(c)}
                        disabled={!!job || c.indexedRecords === 0}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-brand-gold bg-brand-gold/10 hover:bg-brand-gold/20 transition-colors disabled:opacity-40"
                      >
                        <Search className="w-3 h-3" aria-hidden="true" />
                        Find matches
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-brand-gold/[0.08] bg-brand-bg/40 px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-brand-muted">{label}</p>
      <p className="font-display text-lg text-brand-cream mt-0.5">{value}</p>
    </div>
  );
}
