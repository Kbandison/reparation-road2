import type Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getAnthropic, toAiError } from '@/lib/ai/client';
import type { AccountLevel } from '@/lib/ai/limits';
import { ASSISTANT_MODEL, addUsage, EMPTY_USAGE, type TokenUsage } from '@/lib/ai/models';
import { failUsage, finishUsage } from '@/lib/ai/usage';
import type { Profile } from '@/lib/types';
import { closeTurn, plainText } from './history';
import { citationMark } from './sources';
import { ASSISTANT_INSTRUCTIONS, VISITOR_NOTE, viewerNote } from './system-prompt';
import { ASSISTANT_TOOLS, VISITOR_TOOLS, WEB_SEARCH, collectionsLoader, runAssistantTool } from './tools';
import type { AllowanceView, ChatEvent, ChatPart, StoredParts } from './types';

// Server-only: one assistant answer, from the question to the saved reply.

/** Claude calls per question. The last one has to answer in words. */
const MAX_STEPS = 6;
/** A visitor's questions are lookups: a search or two, then the answer. */
const VISITOR_MAX_STEPS = 4;

const SEARCH_WEB_NOTE =
  '(The reader pressed "Search the internet" with this message: after checking the archive, also use web_search to find outside references for it, and link each page you use.)';

/** The signed-in person an answer is for. */
export interface TurnAccount {
  /** Their own client (their bookmarks and activity). */
  client: SupabaseClient;
  userId: string;
  profile: Pick<Profile, 'first_name' | 'email'> | null;
  level: AccountLevel;
  /** Where the answer is saved. */
  threadId: string;
}

export interface TurnInput {
  admin: SupabaseClient;
  /** Null for a visitor who isn't signed in: fewer tools, and nothing is saved. */
  account: TurnAccount | null;
  /** The question. For an account, already saved as the thread's latest user message. */
  text: string;
  /**
   * The reader pressed the globe button: look for outside references as well.
   * Accounts only (visitors have no web search).
   */
  searchWeb?: boolean;
  /** Earlier turns, as Messages API history. */
  history: Anthropic.MessageParam[];
  /** The ai_usage row reserved for this answer (reserveAssistantMessage / reserveVisitorMessage). */
  usageId: string;
  /** Their allowance with this question counted. */
  allowance: AllowanceView;
  /** The id the saved answer gets. */
  messageId: string;
  /** Aborts when the user leaves or presses stop. */
  signal?: AbortSignal;
  send: (event: ChatEvent) => void;
}

/**
 * Answers one question: streams Claude's reply through send(), runs the tools
 * it asks for (up to MAX_STEPS calls), logs the real cost against the
 * reserved slot, and saves the answer to the thread.
 */
export async function runAssistantTurn({
  admin,
  account,
  text,
  searchWeb = false,
  history,
  usageId,
  allowance,
  messageId,
  signal,
  send,
}: TurnInput): Promise<void> {
  // What they asked to be remembered (save_research_goal). Missing before
  // research_community_migration.sql has run, which reads as "nothing saved".
  const memory = account
    ? (await account.client.from('assistant_memory').select('research_goal').eq('user_id', account.userId).maybeSingle()).data
    : null;
  const system: Anthropic.TextBlockParam[] = [
    // Cached: the same for every user and turn.
    { type: 'text', text: ASSISTANT_INSTRUCTIONS, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: account ? viewerNote(account.profile, account.level, memory?.research_goal ?? null) : VISITOR_NOTE },
  ];
  const tools = account ? ASSISTANT_TOOLS : VISITOR_TOOLS;
  const maxSteps = account ? MAX_STEPS : VISITOR_MAX_STEPS;
  // The request to search rides along as a note to the model. It isn't part of
  // what the reader typed, so it isn't saved or shown as their words.
  const asked = searchWeb && account ? `${text}\n\n${SEARCH_WEB_NOTE}` : text;
  const messages: Anthropic.MessageParam[] = [...history, { role: 'user', content: asked }];
  let turn: Anthropic.MessageParam[] = [];
  const ui: ChatPart[] = [];
  let usage: TokenUsage = EMPTY_USAGE;
  let steps = 0;
  let webSearches = 0;
  const ctx = {
    admin,
    account: account && { client: account.client, userId: account.userId },
    // Admins see every collection, like members.
    viewer: account ? { signedIn: true, member: account.level !== 'free' } : { signedIn: false, member: false },
  };
  const collections = collectionsLoader(admin);
  let failure: string | null = null;

  send({ type: 'start', messageId });
  try {
    for (; steps < maxSteps; ) {
      const last = steps === maxSteps - 1;
      steps++;
      const call = getAnthropic().messages.stream(
        {
          model: ASSISTANT_MODEL,
          max_tokens: account ? 16_000 : 4_000,
          system,
          tools,
          messages,
          // Conversational lookups: medium effort answers well and costs less.
          output_config: { effort: 'medium' },
          // Caches the whole prefix, so each tool step re-reads it cheaply.
          cache_control: { type: 'ephemeral' },
          ...(last && { tool_choice: { type: 'none' as const } }),
        },
        { signal },
      );

      let textPart: Extract<ChatPart, { type: 'text' }> | null = null;
      const say = (delta: string) => {
        if (!textPart) {
          textPart = { type: 'text', text: '' };
          ui.push(textPart);
        }
        textPart.text += delta;
        send({ type: 'text', text: delta });
      };
      call.on('text', say);
      // A passage Claude took from a web page arrives as a text block carrying
      // its citations. Mark the end of it with each page it cites, so the chat
      // can number the passage against its sources (lib/assistant/sources.ts).
      call.on('contentBlock', (block) => {
        // A web search just went out (they run on Anthropic's side, mid-call):
        // show it now, so the reader sees searching instead of a silent wait.
        // Its results are filled in once the call ends.
        if (block.type === 'server_tool_use' && block.name === WEB_SEARCH) {
          ui.push({ type: 'tool', id: block.id, name: WEB_SEARCH, input: block.input, state: 'running' });
          send({ type: 'tool-start', id: block.id, name: WEB_SEARCH, input: block.input });
          textPart = null; // what's written next goes under the search, not above it
          return;
        }
        if (block.type !== 'text' || !block.citations?.length) return;
        const pages = new Set(block.citations.flatMap((c) => (c.type === 'web_search_result_location' ? [c.url] : [])));
        for (const url of pages) say(citationMark(url));
      });

      const message = await call.finalMessage();
      usage = addUsage(usage, message.usage);
      webSearches += message.usage.server_tool_use?.web_search_requests ?? 0;
      const said: Anthropic.MessageParam = { role: 'assistant', content: message.content };
      messages.push(said);
      turn.push(said);

      // Web searches ran on Anthropic's side during the call; give each one
      // the pages it found, like the archive tools.
      for (const block of message.content) {
        if (block.type !== 'server_tool_use' || block.name !== WEB_SEARCH) continue;
        const result = message.content.find(
          (b): b is Anthropic.WebSearchToolResultBlock => b.type === 'web_search_tool_result' && b.tool_use_id === block.id,
        );
        // A list is results; anything else is an error object.
        const found = result && Array.isArray(result.content) ? result.content : null;
        const output = found
          ? { results: found.map((r) => ({ title: r.title, url: r.url })) }
          : { error: 'The web search failed.' };
        const part = ui.find((p) => p.type === 'tool' && p.id === block.id);
        if (part?.type === 'tool') {
          part.state = found ? 'done' : 'error';
          part.output = output;
        } else {
          // The stream never announced it: show it whole.
          ui.push({ type: 'tool', id: block.id, name: WEB_SEARCH, input: block.input, state: found ? 'done' : 'error', output });
          send({ type: 'tool-start', id: block.id, name: WEB_SEARCH, input: block.input });
        }
        send({ type: 'tool-end', id: block.id, output, error: !found });
      }

      if (message.stop_reason === 'refusal') {
        const note = "I can't help with that one.";
        ui.push({ type: 'text', text: note });
        send({ type: 'text', text: note });
        break;
      }
      // A long web search paused the turn: sending it back as it stands resumes it.
      if (message.stop_reason === 'pause_turn') continue;
      if (message.stop_reason !== 'tool_use') break;

      const calls = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      const parts = new Map<string, Extract<ChatPart, { type: 'tool' }>>();
      for (const c of calls) {
        const part: Extract<ChatPart, { type: 'tool' }> = { type: 'tool', id: c.id, name: c.name, input: c.input, state: 'running' };
        parts.set(c.id, part);
        ui.push(part);
        send({ type: 'tool-start', id: c.id, name: c.name, input: c.input });
      }
      const results = await Promise.all(
        calls.map(async (c): Promise<Anthropic.ToolResultBlockParam> => {
          const { output, error } = await runAssistantTool(c.name, c.input, ctx, collections);
          const part = parts.get(c.id)!;
          part.state = error ? 'error' : 'done';
          part.output = output;
          send({ type: 'tool-end', id: c.id, output, error });
          return { type: 'tool_result', tool_use_id: c.id, content: JSON.stringify(output), is_error: error };
        }),
      );
      const answered: Anthropic.MessageParam = { role: 'user', content: results };
      messages.push(answered);
      turn.push(answered);
    }
  } catch (err) {
    failure = signal?.aborted ? 'stopped' : toAiError(err, 'assistant').message;
  }

  // Log what it cost. A message that produced nothing doesn't count against the user.
  const answered = plainText(ui).length > 0;
  // Visitor rows have no user, so the flag is how the usage page tells them apart.
  const who = account ? { thread_id: account.threadId } : { visitor: true };
  const meta = { ...who, steps, tools: ui.filter((p) => p.type === 'tool').length, web_searches: webSearches };
  if (failure && !answered) await failUsage(admin, usageId, { model: ASSISTANT_MODEL, usage, error: failure, webSearches, meta: who });
  else await finishUsage(admin, usageId, { model: ASSISTANT_MODEL, usage, meta, webSearches });

  // A visitor's conversation lives in their browser only.
  if (account) {
    if (ui.length > 0) {
      turn = closeTurn(turn);
      const parts: StoredParts = { v: 2, ui, api: turn };
      await admin.from('assistant_messages').insert({ id: messageId, thread_id: account.threadId, role: 'assistant', content: plainText(ui), parts });
    }
    await admin.from('assistant_threads').update({ updated_at: new Date().toISOString() }).eq('id', account.threadId);
  }

  if (failure && failure !== 'stopped') {
    send({ type: 'error', message: answered ? `The answer was cut short: ${failure}` : failure });
  }
  // An account gets a question that produced nothing back. A visitor's cap is
  // a rate limit, which counts attempts, so theirs stands.
  const refund = account && failure && !answered ? 1 : 0;
  send({
    type: 'done',
    allowance: { ...allowance, usedToday: allowance.usedToday - refund, usedMonth: allowance.usedMonth - refund },
  });
}
