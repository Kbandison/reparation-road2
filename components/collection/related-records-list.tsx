'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BadgeCheck, ChevronDown, Flag, Link2, Lock, Star } from 'lucide-react';
import type { RelatedMatch, RelatedRecord, RelatedRecordsResponse } from '@/lib/types';

// Matches shown before "Show more".
const FIRST_SHOWN = 5;

const TIER_LABEL: Record<RelatedMatch['tier'], string> = {
  strong: 'Strong match',
  likely: 'Likely match',
  possible: 'Possible · admins only',
};

const TIER_STYLE: Record<RelatedMatch['tier'], string> = {
  strong: 'bg-brand-gold/10 text-brand-gold',
  likely: 'bg-brand-sage/10 text-brand-sage',
  possible: 'bg-brand-muted/10 text-brand-muted',
};

/** The Related Records for one record: null while loading. */
export function useRelatedRecords(recordId: string, collectionSlug: string) {
  const key = `${collectionSlug}/${recordId}`;
  // Kept with the record it answers, so moving to another record reads as
  // "loading" straight away instead of showing the last record's links.
  const [loaded, setLoaded] = useState<{ key: string; data: RelatedRecordsResponse } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/related-records?recordId=${encodeURIComponent(recordId)}&collectionSlug=${encodeURIComponent(collectionSlug)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Request failed'))))
      // A failed load shows nothing: related records are an extra, not the record.
      .catch((): RelatedRecordsResponse => ({ curated: [], matches: [], canFlag: false }))
      .then((data: RelatedRecordsResponse) => {
        if (!cancelled) setLoaded({ key, data });
      });
    return () => {
      cancelled = true;
    };
  }, [recordId, collectionSlug, key]);

  return loaded?.key === key ? loaded.data : null;
}

export function relatedCount(data: RelatedRecordsResponse | null): number {
  return data ? data.curated.length + data.matches.length : 0;
}

interface ListProps {
  data: RelatedRecordsResponse;
  currentRecordId: string;
  /** Open a record in place (the record pop-up). Without it, items link to the record's page. */
  onNavigate?: (collectionSlug: string, recordId: string) => void;
}

export function RelatedRecordsList({ data, currentRecordId, onNavigate }: ListProps) {
  const [showAll, setShowAll] = useState(false);
  const matches = showAll ? data.matches : data.matches.slice(0, FIRST_SHOWN);
  const hidden = data.matches.length - matches.length;

  return (
    <ul className="space-y-1.5">
      {data.curated.map((rel) => (
        <li key={rel.id}>
          <CuratedItem rel={rel} currentRecordId={currentRecordId} onNavigate={onNavigate} />
        </li>
      ))}
      {matches.map((match) => (
        <li key={match.matchId}>
          {match.locked ? (
            <LockedItem collectionName={match.collectionName} reason={match.locked} />
          ) : (
            <MatchItem match={match} canFlag={data.canFlag} onNavigate={onNavigate} />
          )}
        </li>
      ))}
      {hidden > 0 && (
        <li>
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs text-brand-gold hover:text-brand-gold-light transition-colors"
          >
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            Show {hidden} more
          </button>
        </li>
      )}
    </ul>
  );
}

const ROW = 'w-full flex items-start gap-3 py-2.5 px-3 rounded-xl hover:bg-brand-card-hover transition-colors text-left group';

/** A row that opens a record: in place when the pop-up handles it, otherwise by link. */
function RecordLink({
  collectionSlug,
  recordId,
  onNavigate,
  className,
  children,
}: {
  collectionSlug: string;
  recordId: string;
  onNavigate?: ListProps['onNavigate'];
  className: string;
  children: React.ReactNode;
}) {
  if (onNavigate) {
    return (
      <button type="button" onClick={() => onNavigate(collectionSlug, recordId)} className={className}>
        {children}
      </button>
    );
  }
  return (
    <Link href={`/collection/${collectionSlug}/${encodeURIComponent(recordId)}`} className={className}>
      {children}
    </Link>
  );
}

function CuratedItem({
  rel,
  currentRecordId,
  onNavigate,
}: {
  rel: RelatedRecord;
  currentRecordId: string;
  onNavigate?: ListProps['onNavigate'];
}) {
  const isSource = rel.source_record_id === currentRecordId;
  const slug = isSource ? rel.target_collection_slug : rel.source_collection_slug;
  const id = isSource ? rel.target_record_id : rel.source_record_id;
  const name = isSource ? rel.target_name : rel.source_name;
  const collection = isSource ? rel.target_collection : rel.source_collection;

  if (rel.locked) return <LockedItem collectionName={collection} reason={rel.locked} />;

  // "custom" is the form's placeholder type, not a description.
  const type = rel.relationship_type && rel.relationship_type !== 'custom' ? rel.relationship_type : null;

  return (
    <RecordLink collectionSlug={slug} recordId={id} onNavigate={onNavigate} className={`${ROW} border-l-2 border-brand-gold/30`}>
      <Star className="w-3.5 h-3.5 text-brand-gold mt-0.5 flex-shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 flex-wrap">
          <span className="text-sm text-brand-cream group-hover:text-brand-gold transition-colors truncate">
            {name || 'Related record'}
          </span>
          <Badge className="bg-brand-gold/10 text-brand-gold">{rel.is_featured ? 'Featured' : 'Verified link'}</Badge>
        </span>
        <span className="block text-xs text-brand-muted mt-0.5">
          {collection}
          {type && ` · ${type}`}
        </span>
        {rel.relationship_note && (
          <span className="block text-xs text-brand-muted/70 mt-0.5">{rel.relationship_note}</span>
        )}
      </span>
    </RecordLink>
  );
}

function MatchItem({
  match,
  canFlag,
  onNavigate,
}: {
  match: RelatedMatch;
  canFlag: boolean;
  onNavigate?: ListProps['onNavigate'];
}) {
  return (
    <div className="rounded-xl">
      <RecordLink collectionSlug={match.collectionSlug} recordId={match.slug ?? match.id ?? ''} onNavigate={onNavigate} className={ROW}>
        {match.verified ? (
          <BadgeCheck className="w-3.5 h-3.5 text-brand-gold mt-0.5 flex-shrink-0" aria-hidden="true" />
        ) : (
          <Link2 className="w-3.5 h-3.5 text-brand-muted mt-0.5 flex-shrink-0" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 flex-wrap">
            <span className="text-sm text-brand-cream group-hover:text-brand-gold transition-colors truncate">
              {match.name}
            </span>
            {match.verified ? (
              <Badge className="bg-brand-gold/10 text-brand-gold">Verified</Badge>
            ) : (
              <Badge className={TIER_STYLE[match.tier]}>{TIER_LABEL[match.tier]}</Badge>
            )}
          </span>
          <span className="block text-xs text-brand-muted mt-0.5">
            {match.collectionName}
            {match.label && ` · ${match.label}`}
          </span>
          {match.reasons && match.reasons.length > 0 && (
            <span className="block text-xs text-brand-muted/70 mt-1">{match.reasons.join(' · ')}</span>
          )}
        </span>
      </RecordLink>
      {canFlag && !match.verified && <FlagButton matchId={match.matchId} />}
    </div>
  );
}

/** "Not a match?": sends the match to the admins' review queue. */
function FlagButton({ matchId }: { matchId: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  const send = async () => {
    setState('sending');
    try {
      const res = await fetch('/api/related-records/flag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchId }),
      });
      setState(res.ok ? 'sent' : 'failed');
    } catch {
      setState('failed');
    }
  };

  if (state === 'sent') {
    return <p className="pl-9 pb-2 text-[11px] text-brand-sage" role="status">Thanks. We&apos;ll take a look.</p>;
  }
  return (
    <button
      type="button"
      onClick={send}
      disabled={state === 'sending'}
      className="ml-9 mb-2 inline-flex items-center gap-1 text-[11px] text-brand-muted hover:text-brand-cream transition-colors disabled:opacity-50"
    >
      <Flag className="w-3 h-3" aria-hidden="true" />
      {state === 'failed' ? "Couldn't send. Try again" : 'Not a match?'}
    </button>
  );
}

/** A match in a collection the viewer can't open: that it exists, and how to see it. */
function LockedItem({ collectionName, reason }: { collectionName: string; reason: 'login' | 'subscribe' }) {
  return (
    <Link
      href={reason === 'login' ? `/login?redirect=${encodeURIComponent('/membership')}` : '/membership'}
      className={ROW}
    >
      <Lock className="w-3.5 h-3.5 text-brand-gold mt-0.5 flex-shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-brand-cream group-hover:text-brand-gold transition-colors">
          A related record in {collectionName}
        </span>
        <span className="block text-xs text-brand-muted mt-0.5">
          {reason === 'login' ? 'Members only. Sign in to see it.' : 'Members only. Become a member to see it.'}
        </span>
      </span>
    </Link>
  );
}

function Badge({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-medium whitespace-nowrap ${className}`}>{children}</span>;
}

export function RelatedRecordsSkeleton() {
  return (
    <div className="space-y-2.5" aria-hidden="true">
      {[1, 2, 3].map((i) => (
        <div key={i} className="h-12 rounded-xl bg-brand-card-hover animate-pulse" />
      ))}
    </div>
  );
}
