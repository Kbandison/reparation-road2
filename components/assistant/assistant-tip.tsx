'use client';

import Link from 'next/link';
import { X } from 'lucide-react';
import type { Tip } from '@/lib/assistant/tips';

interface AssistantTipProps {
  tip: Tip;
  /** Which edge of the character the bubble lines up with. */
  align: 'left' | 'right';
  /** Open under the character instead of over it (when it sits near the top). */
  below?: boolean;
  /** They took the tip up: ask its question. */
  onDraft: (draft: string) => void;
  /** They took up a tip that only invites a question: open the chat. */
  onOpen: () => void;
  onDismiss: () => void;
  /** "Don't show tips" — sticks until they turn them back on. */
  onTurnOff: () => void;
}

/**
 * The character's speech bubble. Desktop only (the caller hides it on small
 * screens, where it would cover the page); phones get a dot on the character
 * and the same suggestion inside the chat.
 */
export function AssistantTip({ tip, align, below = false, onDraft, onOpen, onDismiss, onTurnOff }: AssistantTipProps) {
  const { action } = tip;
  const actionClass =
    'inline-flex items-center rounded-lg bg-brand-gold px-2.5 py-1.5 text-xs font-medium text-brand-bg hover:bg-brand-gold-light transition-colors';
  return (
    <div
      role="status"
      className={`rr-tip absolute w-64 rounded-2xl border border-brand-gold/25 bg-brand-card p-3 shadow-2xl ${
        below ? 'top-full mt-3' : 'bottom-full mb-3'
      } ${align === 'right' ? 'right-0' : 'left-0'}`}
    >
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss tip"
        className="absolute top-1.5 right-1.5 p-1 rounded-md text-brand-muted hover:text-brand-cream transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
      <p className="pr-5 text-[13px] leading-snug text-brand-cream">{tip.message}</p>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        {'href' in action ? (
          <Link href={action.href} onClick={onDismiss} className={actionClass}>
            {action.label}
          </Link>
        ) : (
          <button type="button" onClick={() => ('draft' in action ? onDraft(action.draft) : onOpen())} className={actionClass}>
            {action.label}
          </button>
        )}
        <button type="button" onClick={onTurnOff} className="text-[11px] text-brand-muted hover:text-brand-cream underline underline-offset-2">
          Don&apos;t show tips
        </button>
      </div>
      {/* The bubble's tail, pointing at the character */}
      <span
        aria-hidden="true"
        className={`absolute h-3 w-3 rotate-45 border-brand-gold/25 bg-brand-card ${
          below ? '-top-1.5 border-t border-l' : '-bottom-1.5 border-b border-r'
        } ${align === 'right' ? 'right-5' : 'left-5'}`}
      />
    </div>
  );
}
