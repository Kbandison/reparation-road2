'use client';

import { useEffect } from 'react';
import { trackTime } from '@/lib/hooks/use-activity';

interface Props {
  slug: string;
  collectionSlug: string;
}

// Shorter than this is a glance on the way past, not reading.
const MIN_SECONDS = 5;

/**
 * Reports how long a record stayed open and in view. Time in a background tab
 * doesn't count. Sent when the record is closed or the tab is hidden.
 */
export function RecordTimeTracker({ slug, collectionSlug }: Props) {
  useEffect(() => {
    let since: number | null = document.visibilityState === 'visible' ? Date.now() : null;

    const flush = (onLeave: boolean) => {
      if (since === null) return;
      const seconds = (Date.now() - since) / 1000;
      since = null;
      if (seconds >= MIN_SECONDS) trackTime({ slug, collectionSlug }, seconds, onLeave);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush(true);
      else since = Date.now();
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      flush(false);
    };
  }, [slug, collectionSlug]);

  return null;
}
