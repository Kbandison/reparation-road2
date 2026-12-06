'use client';

import { setAssistantPrefs, useAssistantPrefs } from '@/lib/assistant/prefs';

/**
 * The way back for someone who hid the assistant character: shown only while
 * it's hidden, so it isn't one more footer link for everyone else.
 */
export function ShowAssistantLink({ className }: { className?: string }) {
  const prefs = useAssistantPrefs();
  if (!prefs?.hidden) return null;
  return (
    <button type="button" onClick={() => setAssistantPrefs({ hidden: false })} className={className}>
      Show research assistant
    </button>
  );
}
