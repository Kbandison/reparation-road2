import type Anthropic from '@anthropic-ai/sdk';
import type { VisitorAllowance, VisitorReservation } from '@/lib/ai/limits';
import type { AllowanceView } from './types';

// Server-only: the parts of a visitor's (not signed in) assistant question
// that differ from an account's.

/** Visitors ask short lookups; long questions are for accounts. */
export const VISITOR_MAX_QUESTION = 1000;

/** Earlier turns kept, and how much of each. Enough to follow up on an answer. */
const HISTORY_TURNS = 8;
const HISTORY_CHARS = 3000;

/**
 * The earlier conversation as the visitor's browser sent it, cut down to plain
 * text turns the Messages API will accept. Anything malformed is dropped.
 */
export function visitorHistory(raw: unknown): Anthropic.MessageParam[] {
  if (!Array.isArray(raw)) return [];
  const turns: Anthropic.MessageParam[] = [];
  for (const item of raw.slice(-HISTORY_TURNS)) {
    if (!item || typeof item !== 'object') continue;
    const { role, text } = item as { role?: unknown; text?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string' || !text.trim()) continue;
    // A conversation has to open with the user.
    if (turns.length === 0 && role === 'assistant') continue;
    turns.push({ role, content: text.trim().slice(0, HISTORY_CHARS) });
  }
  return turns;
}

export function visitorAllowanceView(a: VisitorAllowance): AllowanceView {
  return { level: 'visitor', caps: { day: a.day, month: null }, usedToday: a.usedToday, usedMonth: 0 };
}

/** "in about 5 hours", from the seconds left in their window. */
function wait(seconds: number): string {
  const hours = Math.ceil(seconds / 3600);
  return hours <= 1 ? 'within the hour' : `in about ${hours} hours`;
}

export function visitorCapMessage(r: Extract<VisitorReservation, { allowed: false }>): string {
  if (r.reason === 'budget') return "The assistant is resting until the 1st: this month's AI budget is spent.";
  if (r.reason === 'site') return `Visitors have asked a lot today, so I'm taking sign-in questions only for now. A free account gets you back in right away.`;
  if (r.day === 0) return 'The assistant is for signed-in researchers right now. A free account takes a minute.';
  return `That's your ${r.day} visitor question${r.day === 1 ? '' : 's'} for today. You can ask again ${wait(r.retryAfter)}, or create a free account for more.`;
}
