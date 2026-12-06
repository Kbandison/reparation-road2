/**
 * The character's unprompted tips. They are written here, not generated: a
 * tip costs nothing and never uses one of the reader's questions. The AI only
 * runs if they press the tip's button, which asks its question.
 *
 * Safe to import from client components.
 */

export type TipKind = 'record' | 'collection' | 'empty-search';

export interface Tip {
  kind: TipKind;
  message: string;
  /** What the button does: ask the assistant this question, or go somewhere. */
  action: { label: string; draft: string } | { label: string; href: string };
}

/** What a page tells the character about itself (see announceToAssistant). */
export type AssistantContext =
  | { kind: 'record'; collectionSlug: string; collectionName: string; recordKey: string; title: string }
  | { kind: 'empty-search'; query: string };

const EVENT = 'rr:assistant-context';

/** Called by a page when something tip-worthy happens on it. */
export function announceToAssistant(context: AssistantContext): void {
  window.dispatchEvent(new CustomEvent<AssistantContext>(EVENT, { detail: context }));
}

/** Listens for announceToAssistant; returns the unsubscribe. */
export function onAssistantContext(handler: (context: AssistantContext) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<AssistantContext>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

const ASK_EVENT = 'rr:assistant-ask';

/**
 * Opens the pop-up assistant and asks it this question straight away. For
 * buttons whose whole meaning is "ask the assistant" (Explain this record).
 */
export function askAssistant(question: string): void {
  window.dispatchEvent(new CustomEvent<string>(ASK_EVENT, { detail: question }));
}

/** Listens for askAssistant; returns the unsubscribe. */
export function onAssistantAsk(handler: (question: string) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<string>).detail);
  window.addEventListener(ASK_EVENT, listener);
  return () => window.removeEventListener(ASK_EVENT, listener);
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The tip for something a page announced. */
export function tipForContext(context: AssistantContext, signedIn: boolean): Tip {
  if (context.kind === 'empty-search') {
    const q = clip(context.query, 60);
    return {
      kind: 'empty-search',
      message: `Nothing for “${q}”? Old records spell names many ways. I can try the variants.`,
      action: { label: 'Try other spellings', draft: `Search the archive for "${q}" and try other spellings of it.` },
    };
  }
  // Explaining a record means reading it, which visitors can't do.
  if (!signedIn) {
    return {
      kind: 'record',
      message: 'With a free account I can explain a record like this one: what it is and what each field means.',
      action: { label: 'Create a free account', href: '/signup' },
    };
  }
  return {
    kind: 'record',
    message: 'Want this record explained? I can say what kind of document it is and what each field means.',
    action: {
      label: 'Explain this record',
      // The same question as the record's own "Explain this record" button (lib/research/explain.ts).
      draft:
        `Explain this record: "${clip(context.title, 120)}" in ${context.collectionName} ` +
        `(collection ${context.collectionSlug}, record ${context.recordKey}). ` +
        'What kind of document is it and why was it made? What does each field mean? What should I look for next?',
    },
  };
}

const COLLECTION_PAGE = /^\/collection\/([^/]+)\/?$/;

/** The tip a page earns just by being opened, if any. */
export function tipForPath(pathname: string): Tip | null {
  const slug = COLLECTION_PAGE.exec(pathname)?.[1];
  if (!slug) return null;
  return {
    kind: 'collection',
    message: 'New to this collection? I can tell you what it holds and how to read its records.',
    action: { label: 'Tell me about it', draft: `What does this collection hold, and how do I read its records? (collection ${decodeURIComponent(slug)})` },
  };
}

const SEEN_KEY = 'rr-assistant-tips-seen';

/**
 * Each kind of tip shows once per browser session, so the character speaks
 * up on a first record or a first collection and then stays quiet.
 * Returns false if this kind was already shown.
 */
export function claimTip(kind: TipKind): boolean {
  try {
    const seen = JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]') as string[];
    if (seen.includes(kind)) return false;
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen, kind]));
    return true;
  } catch {
    // No session storage: better silent than repeating on every page.
    return false;
  }
}
