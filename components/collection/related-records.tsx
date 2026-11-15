'use client';

import {
  RelatedRecordsList,
  RelatedRecordsSkeleton,
  relatedCount,
  useRelatedRecords,
} from '@/components/collection/related-records-list';

interface RelatedRecordsProps {
  recordId: string;
  collectionSlug: string;
}

/** Related Records as a sidebar card on a record's own page. */
export function RelatedRecords({ recordId, collectionSlug }: RelatedRecordsProps) {
  const data = useRelatedRecords(recordId, collectionSlug);
  if (data && relatedCount(data) === 0) return null;

  return (
    <div className="bg-brand-card border border-brand-gold/[0.08] rounded-2xl p-6">
      <h3 className="font-display text-lg font-semibold text-brand-cream mb-4">Related Records</h3>
      {data ? <RelatedRecordsList data={data} currentRecordId={recordId} /> : <RelatedRecordsSkeleton />}
    </div>
  );
}
