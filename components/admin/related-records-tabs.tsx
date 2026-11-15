'use client';

import { useState } from 'react';
import type { Collection } from '@/lib/types';
import { AdminRelatedRecordsManager } from '@/components/admin/admin-related-records-manager';
import { MatchReviewQueue } from '@/components/admin/match-review-queue';
import { PeopleIndexPanel } from '@/components/admin/people-index-panel';

const TABS = [
  { id: 'review', label: 'Review matches' },
  { id: 'links', label: 'Hand-made links' },
  { id: 'index', label: 'Index' },
] as const;

type TabId = (typeof TABS)[number]['id'];

interface Props {
  collections: Pick<Collection, 'slug' | 'name' | 'table_name'>[];
}

export function RelatedRecordsTabs({ collections }: Props) {
  const [tab, setTab] = useState<TabId>('review');

  return (
    <div className="space-y-6">
      <div role="tablist" aria-label="Related Records" className="flex gap-1 border-b border-brand-gold/[0.08] overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`related-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`related-panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${
              tab === t.id
                ? 'border-brand-gold text-brand-gold'
                : 'border-transparent text-brand-muted hover:text-brand-cream'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`related-panel-${tab}`} aria-labelledby={`related-tab-${tab}`}>
        {tab === 'review' && <MatchReviewQueue />}
        {tab === 'links' && <AdminRelatedRecordsManager collections={collections} />}
        {tab === 'index' && <PeopleIndexPanel />}
      </div>
    </div>
  );
}
