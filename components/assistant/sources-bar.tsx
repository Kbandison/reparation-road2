'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BookMarked, ChevronDown, ExternalLink, FileText, Globe, Library } from 'lucide-react';
import type { Source } from '@/lib/assistant/sources';

const KIND_ICON = { record: FileText, collection: Library, web: ExternalLink } as const;

/** A source's link: archive pages stay in the app, outside pages open in a new tab. */
function SourceLink({ source, className, children }: { source: Source; className?: string; children: React.ReactNode }) {
  return source.kind === 'web' ? (
    <a href={source.url} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  ) : (
    <Link href={source.url} className={className}>
      {children}
    </Link>
  );
}

/** The full list: what each source is, where it's from, and what to be careful of. */
export function SourceList({ sources, numbered = true }: { sources: Source[]; numbered?: boolean }) {
  return (
    <ol className="space-y-1">
      {sources.map((s, i) => {
        const Icon = KIND_ICON[s.kind];
        return (
          <li key={s.url}>
            <SourceLink
              source={s}
              className="group flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-brand-card-hover/60 transition-colors"
            >
              {numbered ? (
                <span className="mt-0.5 flex h-4 min-w-4 items-center justify-center rounded bg-brand-gold/15 px-1 text-[10px] font-semibold text-brand-gold">
                  {i + 1}
                </span>
              ) : (
                <Icon className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-brand-muted group-hover:text-brand-gold" aria-hidden="true" />
              )}
              <span className="min-w-0">
                <span className="block truncate text-xs text-brand-cream group-hover:text-brand-gold">{s.title}</span>
                <span className="block truncate text-[10px] text-brand-muted">
                  {s.kind === 'web' ? `${s.detail ?? 'Outside page'} · outside the archive, not verified` : s.detail ?? 'Reparation Road archive'}
                  {s.transcription && ' · includes an AI transcription of the scan'}
                </span>
              </span>
            </SourceLink>
          </li>
        );
      })}
    </ol>
  );
}

interface SourcesBarProps {
  sources: Source[];
  /** Offer to look for outside references (signed-in, latest answer, none found yet). */
  onSearchWeb?: () => void;
}

/** How many sources show as chips before "+N". */
const CHIPS = 3;

/**
 * The strip under an answer: its numbered sources as chips, the full list on
 * demand, and the option to go and find outside references. The numbers match
 * the markers in the answer's text.
 */
export function SourcesBar({ sources, onSearchWeb }: SourcesBarProps) {
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  // The list opens downward, usually past the bottom of the chat: bring it into view.
  useEffect(() => {
    if (open) bar.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [open]);
  if (sources.length === 0 && !onSearchWeb) return null;
  const hasWeb = sources.some((s) => s.kind === 'web');

  return (
    <div ref={bar} className="rounded-xl border border-brand-gold/[0.1] bg-brand-card/50 px-2 py-1.5">
      {sources.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex w-full items-center gap-1.5 text-left"
          >
            <span className="flex-shrink-0 text-[10px] font-semibold uppercase tracking-wide text-brand-muted">Sources</span>
            <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
              {sources.slice(0, CHIPS).map((s, i) => (
                <span
                  key={s.url}
                  className="inline-flex min-w-0 max-w-[9rem] items-center gap-1 rounded-md bg-brand-bg/70 px-1.5 py-0.5 text-[10px] text-brand-cream-muted"
                >
                  <span className="font-semibold text-brand-gold">{i + 1}</span>
                  <span className="truncate">{s.kind === 'web' ? s.detail ?? s.title : s.title}</span>
                </span>
              ))}
              {sources.length > CHIPS && <span className="flex-shrink-0 text-[10px] text-brand-muted">+{sources.length - CHIPS}</span>}
            </span>
            <ChevronDown className={`h-3.5 w-3.5 flex-shrink-0 text-brand-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
            <span className="sr-only">{open ? 'Hide sources' : 'Show all sources'}</span>
          </button>
          {open && (
            <div className="mt-1.5 border-t border-brand-gold/[0.08] pt-1.5">
              <SourceList sources={sources} />
              {/* Honest about the part no source covers. */}
              <p className="px-2 pt-1.5 text-[10px] leading-snug text-brand-muted">
                {hasWeb
                  ? 'Anything without a number is general historical background from the assistant, not from a source.'
                  : 'These are archive sources. General historical background in the answer comes from the assistant, not from a source.'}
              </p>
            </div>
          )}
        </>
      )}
      {onSearchWeb && (
        <button
          type="button"
          onClick={onSearchWeb}
          className={`flex w-full items-center gap-1.5 rounded-lg px-1 py-1 text-left text-[11px] text-brand-gold hover:text-brand-gold-light transition-colors ${
            sources.length > 0 ? 'mt-1 border-t border-brand-gold/[0.08] pt-1.5' : ''
          }`}
        >
          <Globe className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          <span>Search the internet for references</span>
          <span className="ml-auto flex-shrink-0 text-[10px] text-brand-muted">uses 1 question</span>
        </button>
      )}
    </div>
  );
}

/**
 * The "sources used" button beside the assistant's name: how many sources the
 * conversation has drawn on so far. It opens the whole list.
 */
export function SourcesButton({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  if (count === 0) return null;
  const label = `${count} source${count === 1 ? '' : 's'} used in this conversation`;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={label}
      title={label}
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-sans text-[10px] font-semibold transition-colors ${
        open ? 'bg-brand-gold/20 text-brand-gold' : 'bg-brand-gold/10 text-brand-gold hover:bg-brand-gold/20'
      }`}
    >
      <BookMarked className="h-3 w-3" aria-hidden="true" />
      {count}
    </button>
  );
}
