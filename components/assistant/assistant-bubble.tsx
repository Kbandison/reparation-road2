'use client';

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import { X, Plus, Loader2, Maximize2, EyeOff, Lightbulb, LightbulbOff } from 'lucide-react';
import type { ChatMessage } from '@/lib/assistant/types';
import { setAssistantPrefs, useAssistantPrefs } from '@/lib/assistant/prefs';
import { onAssistantAsk } from '@/lib/assistant/tips';
import { useAssistantTip } from '@/lib/hooks/use-assistant-tip';
import { useDragPosition, type CornerPosition } from '@/lib/hooks/use-drag-position';
import { AssistantCharacter } from '@/components/assistant/assistant-character';
import { AssistantTip } from '@/components/assistant/assistant-tip';

const PanelLoading = () => (
  <div className="flex-1 flex items-center justify-center">
    <Loader2 className="w-5 h-5 animate-spin text-brand-gold" />
  </div>
);

// The character is on every page; the chat (and its markdown renderer) is
// downloaded only when someone opens it.
const AssistantChat = dynamic(() => import('@/components/assistant/assistant-chat').then((m) => m.AssistantChat), {
  ssr: false,
  loading: PanelLoading,
});

const STORAGE_KEY = 'rr-assistant-thread-id';
/** The character's width and height, in px. */
const SIZE = 72;
const DEFAULT_POSITION: CornerPosition = { right: 24, bottom: 24 };
/** Gap between the character and the chat panel. */
const PANEL_GAP = 12;
/** The chat panel's width on wide screens (matches lg:w-[520px] below). */
const PANEL_WIDTH = 520;

/** This browser's current thread, created and remembered on first use. */
function rememberedThreadId(): string {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return stored;
  } catch {
    // Storage blocked: fall through to a thread for this visit only.
  }
  const fresh = crypto.randomUUID();
  try {
    localStorage.setItem(STORAGE_KEY, fresh);
  } catch {
    // Same as above.
  }
  return fresh;
}

const headerButton = 'p-1.5 rounded-lg hover:bg-brand-card text-brand-muted hover:text-brand-gold transition-colors';

interface PanelHeaderProps {
  /** The "sources used" button, shown beside the name once there are any. */
  sourcesButton: ReactNode;
  /** Null for a visitor: there is no saved thread to open in full view. */
  threadId: string | null;
  tipsOff: boolean;
  onNewChat: () => void;
  onHide: () => void;
  onClose: () => void;
}

function PanelHeader({ sourcesButton, threadId, tipsOff, onNewChat, onHide, onClose }: PanelHeaderProps) {
  const TipsIcon = tipsOff ? LightbulbOff : Lightbulb;
  const tipsLabel = tipsOff ? 'Turn tips on' : 'Turn tips off';
  return (
    <header className="flex items-center justify-between px-4 py-3 border-b border-brand-gold/[0.08] flex-shrink-0">
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-display text-sm font-semibold text-brand-cream">
          Research Assistant
          {sourcesButton}
        </p>
        <p className="text-[11px] text-brand-muted truncate">Reparation Road archive</p>
      </div>
      <div className="flex items-center gap-1 flex-shrink-0">
        {threadId && (
          <Link href={`/assistant?t=${threadId}`} className={headerButton} title="Open in full view" aria-label="Open in full view">
            <Maximize2 className="w-4 h-4" />
          </Link>
        )}
        <button type="button" onClick={onNewChat} className={headerButton} title="New conversation" aria-label="New conversation">
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setAssistantPrefs({ tipsOff: !tipsOff })}
          className={headerButton}
          title={tipsLabel}
          aria-label={tipsLabel}
          aria-pressed={!tipsOff}
        >
          <TipsIcon className="w-4 h-4" />
        </button>
        <button type="button" onClick={onHide} className={headerButton} title="Hide the assistant" aria-label="Hide the assistant">
          <EyeOff className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-brand-card text-brand-muted hover:text-brand-cream transition-colors"
          title="Close"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}

/**
 * Where the chat panel opens on a wide screen: beside the character, on
 * whichever sides have room. Passed as CSS variables so the phone layout
 * (full screen) can ignore them.
 */
function panelPlacement(position: CornerPosition): CSSProperties {
  const onRight = position.right + SIZE / 2 < window.innerWidth / 2;
  const onBottom = position.bottom + SIZE / 2 < window.innerHeight / 2;
  const clearance = SIZE + PANEL_GAP;
  return {
    // min(): never so far in that the panel's other edge leaves the screen.
    '--ap-right': onRight ? `min(${position.right}px, calc(100vw - ${PANEL_WIDTH + 16}px))` : 'auto',
    '--ap-left': onRight ? 'auto' : `max(16px, calc(100vw - ${position.right + SIZE}px))`,
    '--ap-bottom': onBottom ? `${position.bottom + clearance}px` : 'auto',
    '--ap-top': onBottom ? 'auto' : `calc(100dvh - ${position.bottom - PANEL_GAP}px)`,
    // Whatever room is left on that side of the character.
    '--ap-max-h': onBottom ? `calc(100dvh - ${position.bottom + clearance + 16}px)` : `${Math.max(position.bottom - PANEL_GAP - 16, 240)}px`,
  } as CSSProperties;
}

/**
 * The research assistant's character: a small magnifying glass that sits in
 * the corner of every page, can be dragged anywhere or hidden, offers a tip
 * now and then, and opens the chat when clicked.
 *
 * Signed-in people get their saved conversation (the thread id lives in
 * localStorage so it follows them across pages and reloads). Visitors get a
 * few questions a day and a conversation that lasts until they reload.
 */
export function AssistantBubble({ signedIn }: { signedIn: boolean }) {
  const prefs = useAssistantPrefs();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // The panel stays mounted once opened, so closing it doesn't drop the
  // conversation (a visitor's exists nowhere else).
  const [everOpened, setEverOpened] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [initialMessages, setInitialMessages] = useState<ChatMessage[] | null>(null);
  // Bumped to start a visitor's conversation over.
  const [visitorChat, setVisitorChat] = useState(0);
  const [busy, setBusy] = useState(false);
  // A question to ask as soon as the chat is up (a tip's button, "Explain this record").
  const [question, setQuestion] = useState<{ id: number; text: string } | null>(null);
  // A tip they opened the chat on, kept as a one-tap suggestion on that page.
  const [suggestion, setSuggestion] = useState<{ path: string; label: string; draft: string } | null>(null);

  // The full-page assistant doesn't need a second one in the corner.
  const onAssistantPage = pathname.startsWith('/assistant');
  const visible = prefs !== null && !prefs.hidden && !onAssistantPage;

  const { tip, dismiss } = useAssistantTip({ signedIn, enabled: visible && !prefs?.tipsOff && !open });
  const drag = useDragPosition(prefs?.position ?? DEFAULT_POSITION, SIZE, (position) => setAssistantPrefs({ position }));

  // Load the thread's history whenever the active thread changes.
  useEffect(() => {
    if (!threadId) return;
    let cancelled = false;
    fetch(`/api/assistant/threads/${threadId}`)
      .then((r) => (r.ok ? r.json() : { messages: [] }))
      .then((data: { messages?: ChatMessage[] }) => {
        if (!cancelled) setInitialMessages(data.messages ?? []);
      })
      .catch(() => {
        if (!cancelled) setInitialMessages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [threadId]);

  const openChat = useCallback(() => {
    // The thread is picked when the chat first opens: the one saved in this
    // browser, or a new one. (Not on mount: the server render has no localStorage.)
    if (signedIn && !threadId) setThreadId(rememberedThreadId());
    setEverOpened(true);
    setOpen(true);
  }, [signedIn, threadId]);

  const ask = useCallback(
    (text: string) => {
      setQuestion((q) => ({ id: (q?.id ?? 0) + 1, text }));
      openChat();
    },
    [openChat],
  );

  // A page's own "ask the assistant" button (Explain this record). It works
  // even for someone who hid the character: they pressed a button asking for it.
  useEffect(() => onAssistantAsk(ask), [ask]);

  // Nothing to draw until the browser's preferences are known.
  if (prefs === null) return null;

  const toggle = () => {
    if (drag.consumeDragClick()) return;
    if (open) {
      setOpen(false);
      return;
    }
    // A tip they didn't take up yet stays on offer inside the chat.
    if (tip && 'draft' in tip.action) setSuggestion({ path: pathname, ...tip.action });
    dismiss();
    openChat();
  };

  const takeUpTip = (text: string) => {
    dismiss();
    ask(text);
  };

  const handleNewChat = () => {
    if (!signedIn) {
      setVisitorChat((n) => n + 1);
      return;
    }
    const fresh = crypto.randomUUID();
    try {
      localStorage.setItem(STORAGE_KEY, fresh);
    } catch {
      // Private browsing: the new thread just won't survive a reload.
    }
    setInitialMessages([]);
    setThreadId(fresh);
  };

  const hide = () => {
    setOpen(false);
    dismiss();
    setAssistantPrefs({ hidden: true });
    toast('Research Assistant hidden', {
      description: 'Bring it back any time with “Show research assistant” in the page footer or your dashboard menu.',
      action: { label: 'Undo', onClick: () => setAssistantPrefs({ hidden: false }) },
    });
  };

  const { position } = drag;
  const onRight = position.right + SIZE / 2 < window.innerWidth / 2;
  const nearTop = position.bottom + SIZE + 220 > window.innerHeight;
  const ready = signedIn ? threadId !== null && initialMessages !== null : true;
  const mood = busy ? 'thinking' : tip ? 'tip' : 'idle';

  return (
    <>
      {/* data-assistant-ui: the record viewer leaves keys typed in here alone. */}
      {visible && (
      <div
        data-assistant-ui
        // Over the record viewer (z-100), which is where its tips matter most;
        // under the full-screen scan viewer (z-110).
        className={`group fixed z-[105] ${open ? 'max-lg:hidden' : ''}`}
        style={{
          // min(): a spot saved on a big window still lands on screen in a small one.
          right: `min(${position.right}px, calc(100vw - ${SIZE + 8}px))`,
          bottom: `min(${position.bottom}px, calc(100dvh - ${SIZE + 8}px))`,
        }}
      >
        {tip && !open && !drag.dragging && (
          // Speech bubbles are for wide screens; on a phone they'd cover the page.
          <div className="hidden lg:block">
            <AssistantTip
              tip={tip}
              align={onRight ? 'right' : 'left'}
              below={nearTop}
              onDraft={takeUpTip}
              onOpen={() => {
                dismiss();
                openChat();
              }}
              onDismiss={dismiss}
              onTurnOff={() => {
                dismiss();
                setAssistantPrefs({ tipsOff: true });
              }}
            />
          </div>
        )}

        <button
          type="button"
          onClick={toggle}
          {...drag.handlers}
          aria-label={open ? 'Close research assistant' : 'Open research assistant'}
          aria-expanded={open}
          title="Research Assistant (drag to move)"
          // touch-none: a finger on the character drags it instead of scrolling the page.
          className={`relative block touch-none select-none rounded-full outline-none transition-transform focus-visible:ring-2 focus-visible:ring-brand-gold ${
            drag.dragging ? 'cursor-grabbing scale-110' : 'cursor-grab hover:scale-105'
          }`}
          style={{ width: SIZE, height: SIZE }}
        >
          <AssistantCharacter mood={mood} className="h-full w-full drop-shadow-[0_6px_14px_rgba(0,0,0,0.55)]" />
          {tip && !open && (
            // The phone's stand-in for a speech bubble: something to say is waiting inside.
            <span aria-hidden="true" className="lg:hidden absolute top-0 right-0 h-3 w-3 rounded-full bg-brand-burgundy ring-2 ring-brand-bg" />
          )}
        </button>

        {!open && !drag.dragging && (
          <button
            type="button"
            onClick={hide}
            aria-label="Hide the assistant"
            title="Hide the assistant"
            className="absolute -top-1.5 -left-1.5 hidden h-5 w-5 items-center justify-center rounded-full border border-brand-gold/25 bg-brand-card text-brand-muted opacity-0 transition-opacity hover:text-brand-cream focus-visible:opacity-100 group-hover:opacity-100 lg:flex"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
      )}

      {everOpened && (
        <div
          data-assistant-ui
          role="dialog"
          aria-label="Research Assistant"
          className={`
            fixed z-[106] bg-brand-bg shadow-2xl flex-col overflow-hidden
            inset-0 rounded-none border-0
            lg:inset-auto lg:top-[var(--ap-top)] lg:right-[var(--ap-right)]
            lg:bottom-[var(--ap-bottom)] lg:left-[var(--ap-left)]
            lg:w-[520px] lg:max-w-[calc(100vw-2rem)]
            lg:h-[760px] lg:max-h-[var(--ap-max-h)]
            lg:rounded-2xl lg:border lg:border-brand-gold/[0.12]
            ${open ? 'flex' : 'hidden'}
          `}
          style={{
            ...panelPlacement(position),
            // Respect iOS safe-areas when the panel goes edge-to-edge on phones.
            paddingTop: 'env(safe-area-inset-top, 0)',
            paddingBottom: 'env(safe-area-inset-bottom, 0)',
          }}
        >
          {ready ? (
            <AssistantChat
              // A different conversation is a different chat, not new props on the old one.
              key={signedIn ? threadId : `visitor-${visitorChat}`}
              threadId={threadId ?? 'visitor'}
              initialMessages={initialMessages ?? []}
              visitor={!signedIn}
              compactEmpty
              incomingQuestion={question}
              suggestion={suggestion && suggestion.path === pathname ? suggestion : null}
              onBusyChange={setBusy}
              header={(sourcesButton) => (
                <PanelHeader
                  sourcesButton={sourcesButton}
                  threadId={signedIn ? threadId : null}
                  tipsOff={prefs.tipsOff}
                  onNewChat={handleNewChat}
                  onHide={hide}
                  onClose={() => setOpen(false)}
                />
              )}
            />
          ) : (
            <PanelLoading />
          )}
        </div>
      )}
    </>
  );
}
