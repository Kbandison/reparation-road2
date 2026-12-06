'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { claimTip, onAssistantContext, tipForContext, tipForPath, type Tip } from '@/lib/assistant/tips';

/** How long a page is open before the character speaks up about it. */
const PAGE_DELAY = 2500;
/** A tip that's ignored goes away by itself. */
const TIP_LIFETIME = 15_000;

/**
 * The tip the character is offering right now, if any. Tips come from the
 * page that was opened (a collection) or from something a page announces (a
 * record opened, a search that found nothing), each kind once per session.
 *
 * @param enabled false while tips shouldn't start: turned off, the character
 *   hidden, or the chat already open.
 */
export function useAssistantTip({ signedIn, enabled }: { signedIn: boolean; enabled: boolean }) {
  const pathname = usePathname();
  const [shown, setShown] = useState<{ tip: Tip; path: string } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const candidate = tipForPath(pathname);
    if (!candidate) return;
    const timer = setTimeout(() => {
      if (claimTip(candidate.kind)) setShown({ tip: candidate, path: pathname });
    }, PAGE_DELAY);
    return () => clearTimeout(timer);
  }, [pathname, enabled]);

  useEffect(() => {
    if (!enabled) return;
    return onAssistantContext((context) => {
      const tip = tipForContext(context, signedIn);
      if (claimTip(tip.kind)) setShown({ tip, path: pathname });
    });
  }, [pathname, signedIn, enabled]);

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), TIP_LIFETIME);
    return () => clearTimeout(timer);
  }, [shown]);

  const dismiss = useCallback(() => setShown(null), []);

  // A tip belongs to the page it was offered on.
  return { tip: shown && shown.path === pathname ? shown.tip : null, dismiss };
}
