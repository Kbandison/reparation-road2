'use client';

import { useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import type { Collection, CollectionRecord } from '@/lib/types';
import { outsideSearches, outsideSubject } from '@/lib/research/elsewhere';

interface Props {
  collection: Collection;
  record: CollectionRecord;
}

/** "Search elsewhere": the record's person, looked up on other archives and the web. */
export function SearchElsewhere({ collection, record }: Props) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const subject = useMemo(() => outsideSubject(record, collection), [record, collection]);
  if (!subject) return null;

  return (
    <div className="border-t border-brand-gold/[0.08]">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={listId}
        className="w-full flex items-center gap-2 px-5 py-3 hover:bg-brand-card/50 transition-colors"
      >
        {open ? (
          <ChevronDown className="w-4 h-4 text-brand-muted" aria-hidden="true" />
        ) : (
          <ChevronRight className="w-4 h-4 text-brand-muted" aria-hidden="true" />
        )}
        <span className="text-[11px] text-brand-muted font-medium uppercase tracking-wide">
          Search elsewhere for {subject.name}
        </span>
      </button>
      {open && (
        <div id={listId} className="px-5 pb-4">
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {outsideSearches(subject).map((s) => (
              <li key={s.site}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start gap-2 rounded-xl px-3 py-2 hover:bg-brand-card-hover transition-colors group"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-brand-muted mt-0.5 flex-shrink-0" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm text-brand-cream group-hover:text-brand-gold transition-colors">{s.site}</span>
                    <span className="block text-xs text-brand-muted">{s.about}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-brand-muted/80 mt-2 px-3">
            These open a search on another site in a new tab. Results there aren&apos;t checked by Reparation Road and may be
            about a different person with the same name.
          </p>
        </div>
      )}
    </div>
  );
}
