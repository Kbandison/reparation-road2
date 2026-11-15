'use client';

import { useId, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  RelatedRecordsList,
  RelatedRecordsSkeleton,
  relatedCount,
  useRelatedRecords,
} from '@/components/collection/related-records-list';

interface ModalRelatedRecordsProps {
  recordId: string;
  collectionSlug: string;
  onNavigate: (collectionSlug: string, recordId: string) => void;
}

/** Related Records in the record pop-up's footer: collapsed until asked for. */
export function ModalRelatedRecords({ recordId, collectionSlug, onNavigate }: ModalRelatedRecordsProps) {
  const data = useRelatedRecords(recordId, collectionSlug);
  const [collapsed, setCollapsed] = useState(true);
  const listId = useId();

  const count = relatedCount(data);
  if (data && count === 0) return null;

  return (
    <div className="border-t border-brand-gold/[0.08]">
      <button
        type="button"
        onClick={() => setCollapsed(!collapsed)}
        aria-expanded={!collapsed}
        aria-controls={listId}
        className="w-full flex items-center gap-2 px-5 py-3 hover:bg-brand-card/50 transition-colors"
      >
        {collapsed ? (
          <ChevronRight className="w-4 h-4 text-brand-muted" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-4 h-4 text-brand-muted" aria-hidden="true" />
        )}
        <span className="text-[11px] text-brand-muted font-medium uppercase tracking-wide">
          Related Records
          {data && <span className="ml-1.5 text-brand-gold">({count})</span>}
        </span>
      </button>

      {!collapsed && (
        // The footer sits under the record, so a long list scrolls inside it.
        <div id={listId} className="px-5 pb-4 max-h-[40vh] overflow-y-auto">
          {data ? (
            <RelatedRecordsList data={data} currentRecordId={recordId} onNavigate={onNavigate} />
          ) : (
            <RelatedRecordsSkeleton />
          )}
        </div>
      )}
    </div>
  );
}
