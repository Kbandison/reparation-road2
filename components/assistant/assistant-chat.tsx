'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useAssistantChat } from '@/lib/hooks/use-assistant-chat';
import type { AllowanceView, ChatMessage, ChatPart } from '@/lib/assistant/types';
import {
  Globe,
  MessageCircle,
  Send,
  X,
  Loader2,
  Check,
  AlertCircle,
} from 'lucide-react';
import { ToolResult } from '@/components/assistant/tool-result';
import { SourceList, SourcesBar, SourcesButton } from '@/components/assistant/sources-bar';
import { CITE_MARK, conversationSources, normalizeLinks, sourceKey, sourceNumbers, sourcesFor, type Source } from '@/lib/assistant/sources';

const STARTER_PROMPTS = [
  'Find someone in the archive by name',
  'What collections do you have?',
  'What should I research next?',
  'Suggest records for people in my family tree',
];

/** Visitors can search and browse, not read records or keep a history. */
const VISITOR_PROMPTS = [
  'Find someone in the archive by name',
  'What collections do you have?',
  'What does a membership open up?',
];

const TOOL_LABELS: Record<string, string> = {
  search_archive: 'Searching the archive',
  search_collections: 'Searching collections',
  list_collections: 'Listing collections',
  get_collection_info: 'Looking up collection',
  get_record: 'Fetching record',
  get_related_records: 'Finding related records',
  list_my_bookmarks: 'Reading your bookmarks',
  list_my_recent_activity: 'Reviewing your recent activity',
  list_my_family_tree: 'Reading your family tree',
  save_research_goal: 'Saving your research goal',
  forget_research_goal: 'Forgetting your research goal',
  web_search: 'Searching the web',
};

function inputSummary(input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const values = Object.values(input as Record<string, unknown>)
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .slice(0, 2);
  if (values.length === 0) return '';
  return values
    .map((v) => `“${v.length > 30 ? v.slice(0, 27) + '…' : v}”`)
    .join(' · ');
}

type ToolPart = Extract<ChatPart, { type: 'tool' }>;

function ToolCard({ part }: { part: ToolPart }) {
  const name = part.name;
  const label = TOOL_LABELS[name] ?? name;
  const busy = part.state === 'running';
  const failed = part.state === 'error';
  const done = part.state === 'done';
  const summary = inputSummary(part.input);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2 px-3 py-1.5 text-[11px] text-brand-muted bg-brand-card/60 border border-brand-gold/[0.08] rounded-lg">
        {busy ? (
          <Loader2 className="w-3 h-3 animate-spin text-brand-gold flex-shrink-0" />
        ) : failed ? (
          <AlertCircle className="w-3 h-3 text-brand-burgundy flex-shrink-0" />
        ) : (
          <Check className="w-3 h-3 text-brand-gold flex-shrink-0" />
        )}
        <span className="truncate">
          <span className="text-brand-cream-muted">{label}</span>
          {summary && <span className="ml-1">{summary}</span>}
        </span>
      </div>
      {done && <ToolResult toolName={name} output={part.output} />}
    </div>
  );
}

const NO_NUMBERS = new Map<string, number>();
const NO_SOURCES: Source[] = [];

/**
 * @param numbers each source's number by address (lib/assistant/sources.ts);
 *   a link to a source gets its number beside it, like a footnote.
 */
function MarkdownText({ text, numbers = NO_NUMBERS }: { text: string; numbers?: Map<string, number> }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        p: ({ children }) => (
          <p className="leading-relaxed [&:not(:last-child)]:mb-2">{children}</p>
        ),
        a: ({ href, children }) => {
          if (!href) return <>{children}</>;
          const isInternal = href.startsWith('/') && !href.startsWith('//');
          const key = sourceKey(href);
          const number = key ? numbers.get(key) : undefined;
          const marker = number ? (
            <sup className="ml-0.5 rounded bg-brand-gold/15 px-1 text-[9px] font-semibold text-brand-gold no-underline">{number}</sup>
          ) : null;
          const external = { target: '_blank', rel: 'noopener noreferrer' };
          // A web citation the server marked: only its number shows, linked to the page.
          if (children === CITE_MARK) {
            return marker ? (
              <a href={href} {...external} aria-label={`Source ${number}`} className="no-underline">
                {marker}
              </a>
            ) : null;
          }
          const className =
            'text-brand-gold hover:text-brand-gold-light underline underline-offset-2 decoration-brand-gold/40 hover:decoration-brand-gold break-words';
          return isInternal ? (
            <>
              <Link href={href} className={className}>
                {children}
              </Link>
              {marker}
            </>
          ) : (
            <>
              <a href={href} {...external} className={className}>
                {children}
              </a>
              {marker}
            </>
          );
        },
        ul: ({ children }) => (
          <ul className="list-disc list-outside pl-5 space-y-1 [&:not(:last-child)]:mb-2">
            {children}
          </ul>
        ),
        ol: ({ children }) => (
          <ol className="list-decimal list-outside pl-5 space-y-1 [&:not(:last-child)]:mb-2">
            {children}
          </ol>
        ),
        li: ({ children }) => <li className="leading-relaxed">{children}</li>,
        strong: ({ children }) => (
          <strong className="font-semibold text-brand-cream">{children}</strong>
        ),
        em: ({ children }) => <em className="italic">{children}</em>,
        h1: ({ children }) => (
          <h3 className="font-display text-base font-semibold text-brand-cream mt-1 mb-1">
            {children}
          </h3>
        ),
        h2: ({ children }) => (
          <h3 className="font-display text-sm font-semibold text-brand-cream mt-1 mb-1">
            {children}
          </h3>
        ),
        h3: ({ children }) => (
          <h4 className="font-display text-sm font-semibold text-brand-cream mt-1 mb-1">
            {children}
          </h4>
        ),
        blockquote: ({ children }) => (
          <blockquote className="border-l-2 border-brand-gold/30 pl-3 text-brand-muted [&:not(:last-child)]:mb-2">
            {children}
          </blockquote>
        ),
        code: ({ children }) => (
          <code className="bg-brand-bg/60 border border-brand-gold/[0.08] px-1 py-0.5 rounded text-[12px] font-mono">
            {children}
          </code>
        ),
        pre: ({ children }) => (
          <pre className="bg-brand-bg/60 border border-brand-gold/[0.08] rounded-lg p-2 overflow-x-auto text-[12px] font-mono [&:not(:last-child)]:mb-2 [&_code]:bg-transparent [&_code]:border-0 [&_code]:p-0">
            {children}
          </pre>
        ),
        hr: () => <hr className="border-brand-gold/[0.08] my-2" />,
      }}
    >
      {normalizeLinks(text)}
    </ReactMarkdown>
  );
}

interface MessageBubbleProps {
  message: ChatMessage;
  /** The answer's sources (empty for the user's own messages). */
  sources: Source[];
}

function MessageBubble({ message, sources }: MessageBubbleProps) {
  const isUser = message.role === 'user';
  const numbers = useMemo(() => sourceNumbers(sources), [sources]);
  const renderable = message.parts.filter((p) => (p.type === 'text' && p.text.length > 0) || p.type === 'tool');
  if (renderable.length === 0) return null;
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className="max-w-[85%] space-y-1.5">
        {renderable.map((part, i) => {
          if (part.type === 'text') {
            return (
              <div
                key={i}
                className={`rounded-2xl px-3 py-2 text-sm break-words ${
                  isUser
                    ? 'bg-brand-gold/[0.12] text-brand-cream border border-brand-gold/20 leading-relaxed whitespace-pre-wrap'
                    : 'bg-brand-card text-brand-cream border border-brand-gold/[0.06]'
                }`}
              >
                {isUser ? part.text : <MarkdownText text={part.text} numbers={numbers} />}
              </div>
            );
          }
          return <ToolCard key={part.id} part={part} />;
        })}
        {!isUser && <SourcesBar sources={sources} />}
      </div>
    </div>
  );
}

/** "38 of 50 questions left this month", or nothing for admins. */
function AllowanceLine({ allowance }: { allowance: AllowanceView | null }) {
  if (!allowance?.caps) return null;
  const today = Math.max(0, allowance.caps.day - allowance.usedToday);
  // Visitors have a daily cap only.
  if (allowance.caps.month === null) {
    return (
      <p className="px-4 pb-2 text-[10px] text-brand-muted">
        {today} visitor question{today === 1 ? '' : 's'} left today ·{' '}
        <Link href="/signup" className="text-brand-gold hover:text-brand-gold-light underline underline-offset-2">
          a free account gets more
        </Link>
      </p>
    );
  }
  const month = Math.max(0, allowance.caps.month - allowance.usedMonth);
  return (
    <p className="px-4 pb-2 text-[10px] text-brand-muted">
      {Math.min(month, today)} question{Math.min(month, today) === 1 ? '' : 's'} left today · {month} of {allowance.caps.month} this month
    </p>
  );
}

interface AssistantChatProps {
  threadId: string;
  initialMessages: ChatMessage[];
  /** Text the box starts with; the user still has to send it. */
  draft?: string;
  /**
   * A question handed over from outside the chat (a tip's button, "Explain
   * this record"). Each new id is asked once, straight away; if an answer is
   * already being written it waits in the box instead.
   */
  incomingQuestion?: { id: number; text: string } | null;
  /** A one-tap suggestion shown above the box (the current page's tip); tapping it asks. */
  suggestion?: { label: string; draft: string } | null;
  /** Not signed in: a few questions a day, links to records only, nothing saved. */
  visitor?: boolean;
  /** Tells the caller when an answer is being written (the character "reads"). */
  onBusyChange?: (busy: boolean) => void;
  /**
   * Header slot — caller renders bubble controls / page title etc. Given as a
   * function, it receives the "sources used" button to place beside the title.
   */
  header?: ReactNode | ((sourcesButton: ReactNode) => ReactNode);
  /** Override for the empty-state copy when there's no chat history yet. */
  emptyHint?: ReactNode;
  /** Extra classes on the outer container. */
  className?: string;
  /** Tighten the empty-state padding (used in the narrow bubble). */
  compactEmpty?: boolean;
  /** Fires after each assistant turn completes — useful for refreshing
   *  surrounding UI (e.g. the threads sidebar). */
  onFinish?: () => void;
}

/**
 * Headless-ish chat component shared by the floating bubble and the full
 * /assistant page. Consumers provide the active thread id, the initial
 * message history, and a header slot — this component handles the streaming,
 * tool-call rendering, markdown formatting, and the composer.
 */
export function AssistantChat({
  threadId,
  initialMessages,
  header,
  emptyHint,
  className,
  compactEmpty,
  onFinish,
  draft,
  incomingQuestion,
  suggestion,
  visitor = false,
  onBusyChange,
}: AssistantChatProps) {
  const [input, setInput] = useState(draft ?? '');
  const inputRef = useRef<HTMLInputElement>(null);

  const { messages, sendMessage, status, stop, error, refusal, allowance } = useAssistantChat({
    threadId,
    initialMessages,
    visitor,
    onFinish,
  });

  // Each answer's sources, worked out once per change to the conversation.
  const sourcesByMessage = useMemo(
    () => new Map(messages.filter((m) => m.role === 'assistant').map((m) => [m.id, sourcesFor(m.parts)])),
    [messages],
  );
  const allSources = useMemo(() => conversationSources([...sourcesByMessage.values()]), [sourcesByMessage]);
  const [showSources, setShowSources] = useState(false);
  const sourcesButton = <SourcesButton count={allSources.length} open={showSources} onToggle={() => setShowSources((s) => !s)} />;

  const scrollerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status]);

  // The globe is a switch, not a button that asks (Kevin, 2026-12-06): while
  // it's lit, each question sent also searches the internet. It stays lit
  // until pressed again, so a follow-up doesn't silently drop the search.
  const [webOn, setWebOn] = useState(false);
  // Whether the answer now being written was asked with the internet on.
  const [askedWithWeb, setAskedWithWeb] = useState(false);

  const send = () => {
    const text = input.trim();
    if (!text || status !== 'ready') return;
    const web = webOn && !visitor;
    setAskedWithWeb(web);
    void sendMessage(text, { web });
    setInput('');
  };

  const busy = status === 'streaming' || status === 'submitted';

  // What to say is happening, for the whole wait: before the answer starts,
  // between its steps, and while it's being written. A step that's running
  // shows its own spinner on its card, so the line steps back for it.
  const latest = messages[messages.length - 1];
  const answering = busy && latest?.role === 'assistant' ? latest.parts : [];
  const lastPart = answering[answering.length - 1];
  const activity = !busy
    ? null
    : lastPart?.type === 'tool' && lastPart.state === 'running'
      ? null
      : lastPart?.type === 'text'
        ? 'Writing…'
        : askedWithWeb && !answering.some((p) => p.type === 'tool' && p.name === 'web_search')
          ? 'Searching the archive, then the internet…'
          : answering.length > 0
            ? 'Reading what it found…'
            : 'Thinking…';

  // Ask a handed-over question once. The ref, not state, marks it asked: the
  // effect must not ask twice when it re-runs (a new sendMessage, Strict Mode).
  const askedId = useRef<number | null>(null);
  // One that arrived mid-answer waits in the box. (Adjusted during render: it's derived from props.)
  const [seenId, setSeenId] = useState<number | null>(null);
  if (incomingQuestion && incomingQuestion.id !== seenId) {
    setSeenId(incomingQuestion.id);
    if (busy) setInput(incomingQuestion.text);
  }
  useEffect(() => {
    if (!incomingQuestion || askedId.current === incomingQuestion.id) return;
    askedId.current = incomingQuestion.id;
    if (status === 'ready') void sendMessage(incomingQuestion.text);
  }, [incomingQuestion, status, sendMessage]);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  return (
    <div className={`relative flex flex-col flex-1 min-h-0 ${className ?? ''}`}>
      {typeof header === 'function' ? header(sourcesButton) : header}
      {/* No header slot to put it in (the full-page view): its own slim row. */}
      {header === undefined && allSources.length > 0 && (
        <div className="flex items-center gap-2 px-4 pt-2 text-[11px] text-brand-muted">Sources used {sourcesButton}</div>
      )}
      {showSources && allSources.length > 0 && (
        <div className="mx-3 mt-2 max-h-56 flex-shrink-0 overflow-y-auto rounded-xl border border-brand-gold/20 bg-brand-card p-2 shadow-lg">
          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-brand-muted">
            Sources used in this conversation
          </p>
          <SourceList sources={allSources} numbered={false} />
        </div>
      )}

      <div
        ref={scrollerRef}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3"
      >
        {messages.length === 0 ? (
          <div className={compactEmpty ? 'text-center py-8 px-4' : 'text-center py-14 px-6'}>
            <MessageCircle className="w-7 h-7 text-brand-gold/40 mx-auto mb-3" />
            <div className="text-xs text-brand-muted leading-relaxed mb-4">
              {emptyHint ??
                (visitor ? (
                  <>
                    Ask me who and what is in the archive and I&apos;ll point you to the records. To read them with
                    me,{' '}
                    <Link href="/signup" className="text-brand-gold hover:text-brand-gold-light underline underline-offset-2">
                      create a free account
                    </Link>
                    .
                  </>
                ) : (
                  <>
                    Ask anything about the archive — collections, records, how
                    to research a name, or how to use the site.
                  </>
                ))}
            </div>
            <div className="flex flex-col gap-1.5 max-w-sm mx-auto">
              {(visitor ? VISITOR_PROMPTS : STARTER_PROMPTS).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => {
                    if (status !== 'ready') return;
                    void sendMessage(prompt);
                  }}
                  disabled={status !== 'ready'}
                  className="text-left text-xs text-brand-cream-muted hover:text-brand-cream bg-brand-card/60 hover:bg-brand-card border border-brand-gold/[0.08] hover:border-brand-gold/25 rounded-lg px-3 py-2 transition-colors disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => <MessageBubble key={m.id} message={m} sources={sourcesByMessage.get(m.id) ?? NO_SOURCES} />)
        )}
        {activity && (
          <div role="status" className="flex items-center gap-2 px-1 text-xs text-brand-muted">
            <Loader2 className="w-3 h-3 animate-spin text-brand-gold" />
            {activity}
          </div>
        )}
        {error && (
          <div role="alert" className="text-xs text-brand-burgundy-light bg-brand-burgundy/10 border border-brand-burgundy/20 rounded-lg px-3 py-2">
            {error}
          </div>
        )}
        {refusal && (
          <div role="alert" className="text-xs text-brand-cream bg-brand-gold/[0.08] border border-brand-gold/25 rounded-lg px-3 py-2 space-y-1.5">
            <p>{refusal.error}</p>
            {refusal.allowance.level === 'free' && refusal.reason !== 'budget' && (
              <Link href="/membership" className="inline-block text-brand-gold hover:text-brand-gold-light underline underline-offset-2">
                See membership
              </Link>
            )}
            {refusal.allowance.level === 'visitor' && refusal.reason !== 'budget' && (
              <p className="flex gap-3">
                <Link href="/signup" className="text-brand-gold hover:text-brand-gold-light underline underline-offset-2">
                  Create a free account
                </Link>
                <Link href="/login" className="text-brand-gold hover:text-brand-gold-light underline underline-offset-2">
                  Sign in
                </Link>
              </p>
            )}
          </div>
        )}
      </div>

      {/* The subscribe signal: visitors always see what an account adds. */}
      {visitor && messages.length > 0 && (
        <p className="mx-3 mb-2 rounded-lg border border-brand-gold/20 bg-brand-gold/[0.06] px-3 py-2 text-[11px] leading-snug text-brand-cream-muted">
          You&apos;re seeing links only.{' '}
          <Link href="/signup" className="text-brand-gold hover:text-brand-gold-light underline underline-offset-2">
            Create a free account
          </Link>{' '}
          to read records with me, or{' '}
          <Link href="/membership" className="text-brand-gold hover:text-brand-gold-light underline underline-offset-2">
            become a member
          </Link>{' '}
          to open every collection.
        </p>
      )}
      {suggestion && !busy && !input && (
        <div className="px-3 pb-2">
          <button
            type="button"
            onClick={() => void sendMessage(suggestion.draft)}
            className="max-w-full truncate rounded-lg border border-brand-gold/25 bg-brand-gold/[0.08] px-3 py-1.5 text-xs text-brand-gold hover:bg-brand-gold/[0.14] transition-colors"
          >
            {suggestion.label}
          </button>
        </div>
      )}
      <AllowanceLine allowance={allowance} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="flex gap-2 px-3 py-3 border-t border-brand-gold/[0.08] flex-shrink-0"
      >
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={webOn && !visitor ? 'Ask the archive and the internet…' : 'Ask the archive…'}
          disabled={busy}
          className="flex-1 bg-brand-card border border-brand-gold/[0.08] rounded-xl px-3 py-2 text-sm text-brand-cream placeholder:text-brand-muted focus:outline-none focus:border-brand-gold/30 disabled:opacity-60"
        />
        {busy ? (
          <button
            type="button"
            onClick={() => stop()}
            className="px-3 rounded-xl bg-brand-card border border-brand-gold/15 text-brand-muted hover:text-brand-cream transition-colors"
            title="Stop"
            aria-label="Stop"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <>
          {/* Visitors have no web search. */}
          {!visitor && (
            <button
              type="button"
              onClick={() => setWebOn((on) => !on)}
              aria-pressed={webOn}
              aria-label="Search the internet too"
              title={webOn ? 'Internet search is on for your questions. Click to turn it off.' : 'Also search the internet when you ask'}
              className={`px-3 rounded-xl border transition-colors ${
                webOn
                  ? 'bg-brand-gold/20 border-brand-gold text-brand-gold'
                  : 'bg-brand-card border-brand-gold/[0.12] text-brand-muted hover:text-brand-gold hover:border-brand-gold/30'
              }`}
            >
              <Globe className="w-4 h-4" />
            </button>
          )}
          <button
            type="submit"
            disabled={!input.trim()}
            className="px-3 rounded-xl bg-brand-gold text-brand-bg hover:bg-brand-gold-light disabled:opacity-40 transition-colors"
            aria-label="Send"
          >
            <Send className="w-4 h-4" />
          </button>
          </>
        )}
      </form>
    </div>
  );
}
