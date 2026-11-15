'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, MessageSquarePlus, MessagesSquare, Users } from 'lucide-react';
import type { CommunityResponse } from '@/lib/research/community';

type Target =
  | { kind: 'record'; collectionSlug: string; recordSlug: string; recordId: string; title: string }
  | { kind: 'search'; query: string };

interface Props {
  target: Target;
  /** Sits flush in the record pop-up's footer, or as a card on a page. */
  variant?: 'footer' | 'card';
}

function urlFor(target: Target): string {
  const params =
    target.kind === 'search'
      ? new URLSearchParams({ type: 'search', q: target.query })
      : new URLSearchParams({ type: 'record', collection: target.collectionSlug, record: target.recordSlug, id: target.recordId });
  return `/api/research/community?${params}`;
}

/**
 * Other members researching the same record or search: who they are (those
 * who allow it), threads about it, and what they also opened. Members only;
 * shows nothing to anyone else, and nothing when no one else has been here.
 */
export function ResearchCommunity({ target, variant = 'footer' }: Props) {
  const url = urlFor(target);
  const [loaded, setLoaded] = useState<{ url: string; data: CommunityResponse } | null>(null);
  const [open, setOpen] = useState(false);
  const panelId = useId();

  useEffect(() => {
    let cancelled = false;
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Request failed'))))
      .then((data: CommunityResponse) => {
        if (!cancelled) setLoaded({ url, data });
      })
      // An extra, not the record: a failed load shows nothing.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url]);

  const data = loaded?.url === url ? loaded.data : null;
  if (!data) return null;

  const shell = variant === 'footer'
    ? 'border-t border-brand-gold/[0.08]'
    : 'bg-brand-card border border-brand-gold/[0.08] rounded-2xl';

  if (data.status === 'private') {
    return (
      <div className={`${shell} px-5 py-3 text-xs text-brand-muted`}>
        Your research activity is private, so other members&apos; isn&apos;t shown.{' '}
        <Link href="/dashboard/settings" className="text-brand-gold hover:text-brand-gold-light">Change this in Settings</Link>.
      </div>
    );
  }

  // Off site-wide, or not a member: nothing to show.
  if (data.status !== 'ok') return null;

  const { count, researchers, alsoViewed, discussions } = data;
  if (count === 0 && alsoViewed.length === 0 && discussions.length === 0) return null;

  const what = target.kind === 'search' ? 'searched for this' : 'researched this record';
  const summary =
    count > 0
      ? `${count} other member${count === 1 ? ' has' : 's have'} ${what}`
      : discussions.length > 0
        ? `${discussions.length} discussion${discussions.length === 1 ? '' : 's'} about this record`
        : 'Members who viewed this also viewed';

  const discussHref =
    target.kind === 'record'
      ? `/forum/new?${new URLSearchParams({ record: target.recordSlug || target.recordId, collection: target.collectionSlug, title: target.title })}`
      : `/forum/new?${new URLSearchParams({ title: `Researching ${target.query}` })}`;

  return (
    <div className={shell}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={panelId}
        className="w-full flex items-center gap-2 px-5 py-3 text-left hover:bg-brand-card/50 transition-colors"
      >
        <Users className="w-4 h-4 text-brand-gold flex-shrink-0" aria-hidden="true" />
        <span className="text-xs text-brand-cream flex-1">{summary}</span>
        <ChevronDown className={`w-4 h-4 text-brand-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div id={panelId} className="px-5 pb-4 space-y-4">
          {researchers.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {researchers.map((r, i) => {
                const chip = (
                  <span className="inline-flex items-center gap-2 rounded-full border border-brand-gold/[0.15] bg-brand-bg/40 pl-1 pr-3 py-1 text-xs text-brand-cream">
                    <span
                      className="w-5 h-5 rounded-full bg-brand-gold/15 bg-cover bg-center flex items-center justify-center text-[10px] text-brand-gold"
                      style={r.avatarUrl ? { backgroundImage: `url(${JSON.stringify(r.avatarUrl)})` } : undefined}
                      aria-hidden="true"
                    >
                      {!r.avatarUrl && r.name.replace(/^@/, '').charAt(0).toUpperCase()}
                    </span>
                    {r.name}
                  </span>
                );
                return (
                  <li key={r.handle ?? i}>
                    {r.handle ? (
                      <Link href={`/forum/u/${r.handle}`} className="hover:opacity-80 transition-opacity">{chip}</Link>
                    ) : chip}
                  </li>
                );
              })}
              {count > researchers.length && (
                <li className="self-center text-xs text-brand-muted">and {count - researchers.length} more</li>
              )}
            </ul>
          )}

          {discussions.length > 0 && (
            <ul className="space-y-1">
              {discussions.map((d) => (
                <li key={d.url}>
                  <Link href={d.url} className="flex items-center gap-2 text-sm text-brand-cream hover:text-brand-gold transition-colors">
                    <MessagesSquare className="w-3.5 h-3.5 text-brand-muted flex-shrink-0" aria-hidden="true" />
                    <span className="truncate">{d.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <Link
            href={discussHref}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium bg-brand-gold/10 text-brand-gold hover:bg-brand-gold/20 transition-colors"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
            Start a discussion
          </Link>

          {alsoViewed.length > 0 && (
            <div>
              <p className="text-[11px] text-brand-muted font-medium uppercase tracking-wide mb-1.5">
                Members who viewed this also viewed
              </p>
              <ul className="space-y-1">
                {alsoViewed.map((v) => (
                  <li key={v.url}>
                    <Link href={v.url} className="block rounded-xl px-3 py-2 -mx-3 hover:bg-brand-card-hover transition-colors group">
                      <span className="block text-sm text-brand-cream group-hover:text-brand-gold transition-colors truncate">{v.name}</span>
                      <span className="block text-xs text-brand-muted">
                        {v.collectionName} · {v.viewers} members
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
