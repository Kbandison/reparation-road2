import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Profile } from '@/lib/types';
import { AiError, isMissingSchema } from './client';
import { ASSISTANT_MODEL } from './models';
import { checkRateLimit, peekRateLimit } from '@/lib/rate-limit';
import { totalSpendThisMonth } from './usage';

// Server-only: reads app_settings and reserves usage with the service-role client.

const CapSchema = z.object({ day: z.number().int().min(0), month: z.number().int().min(0) });

export const AiLimitsSchema = z.object({
  free: CapSchema,
  member: CapSchema,
  /**
   * People who aren't signed in. day is per visitor (by IP address); site_day
   * is every visitor together, so a crowd or a botnet can't run up the bill.
   * 0 for day turns the visitor assistant off.
   */
  visitor: z.object({ day: z.number().int().min(0), site_day: z.number().int().min(0) }),
  /** Total AI spend allowed per calendar month (UTC), every feature together. */
  monthly_budget_usd: z.number().min(0),
  /** Spend at which the assistant pauses for everyone but admins, leaving room for admin work. */
  assistant_pause_usd: z.number().min(0),
});

export type AiLimits = z.infer<typeof AiLimitsSchema>;

/** Kevin's numbers (2026-10-25); the admin can change them in app_settings.ai_limits. */
export const DEFAULT_AI_LIMITS: AiLimits = {
  free: { day: 10, month: 50 },
  member: { day: 40, month: 400 },
  // Kevin, 2026-12-06: visitors may ask, on a small cap. At about a cent a
  // question, 300 a day is at most ~$3 a day.
  visitor: { day: 3, site_day: 300 },
  monthly_budget_usd: 500,
  assistant_pause_usd: 450,
};

/** The current limits, falling back to the defaults for anything missing or malformed. */
export async function getAiLimits(admin: SupabaseClient): Promise<AiLimits> {
  const { data } = await admin.from('app_settings').select('value').eq('key', 'ai_limits').maybeSingle();
  const parsed = AiLimitsSchema.partial().safeParse(data?.value ?? {});
  return { ...DEFAULT_AI_LIMITS, ...(parsed.success ? parsed.data : {}) };
}

export type AccountLevel = 'free' | 'member' | 'admin';

export function accountLevel(profile: Pick<Profile, 'role' | 'subscription_status'> | null): AccountLevel {
  if (profile?.role === 'admin') return 'admin';
  if (profile?.subscription_status === 'paid' || profile?.subscription_status === 'donor') return 'member';
  return 'free';
}

/** A level's caps; admins have none. */
export function capsFor(level: AccountLevel, limits: AiLimits): { day: number; month: number } | null {
  return level === 'admin' ? null : limits[level];
}

export type CapReason = 'day' | 'month' | 'budget';

export interface Allowance {
  level: AccountLevel;
  caps: { day: number; month: number } | null;
  usedToday: number;
  usedMonth: number;
}

export type Reservation =
  | ({ allowed: true; usageId: string } & Allowance)
  | ({ allowed: false; reason: CapReason } & Allowance);

/**
 * Claims one assistant message against the user's caps and the monthly budget,
 * atomically (see ai_reserve_assistant_message). The reserved row is filled in
 * by finishUsage, or released by failUsage if the message never completes.
 */
export async function reserveAssistantMessage(
  admin: SupabaseClient,
  userId: string,
  level: AccountLevel,
): Promise<Reservation> {
  const limits = await getAiLimits(admin);
  const caps = capsFor(level, limits);
  const { data, error } = await admin.rpc('ai_reserve_assistant_message', {
    p_user_id: userId,
    p_model: ASSISTANT_MODEL,
    p_day_limit: caps?.day ?? null,
    p_month_limit: caps?.month ?? null,
    p_pause_at: level === 'admin' ? null : limits.assistant_pause_usd,
  });
  if (error) throw new Error(`Couldn't check AI usage: ${error.message}`);
  const row = (data as { allowed: boolean; reason: CapReason | null; used_today: number; used_month: number; usage_id: string | null }[])[0];
  const base = { level, caps, usedToday: row.used_today, usedMonth: row.used_month };
  return row.allowed && row.usage_id
    ? { allowed: true, usageId: row.usage_id, ...base }
    : { allowed: false, reason: row.reason ?? 'budget', ...base };
}

/** What the user has used and has left, without reserving anything. */
export async function assistantAllowance(admin: SupabaseClient, userId: string, level: AccountLevel): Promise<Allowance> {
  const [limits, usage] = await Promise.all([
    getAiLimits(admin),
    admin.rpc('ai_assistant_usage', { p_user_id: userId }),
  ]);
  if (usage.error) throw new Error(`Couldn't read AI usage: ${usage.error.message}`);
  const row = (usage.data as { used_today: number; used_month: number }[])[0] ?? { used_today: 0, used_month: 0 };
  return { level, caps: capsFor(level, limits), usedToday: row.used_today, usedMonth: row.used_month };
}

/* -------------------------------------------------------------------------- */
/* Visitors (not signed in)                                                    */
/* -------------------------------------------------------------------------- */

// A visitor has no account to count against, so their cap is a rate limit on
// their IP address (lib/rate-limit.ts, counted in Postgres). The window is 24
// hours from their first question rather than a calendar day.
const VISITOR_WINDOW = 24 * 60 * 60;
const visitorKey = (ip: string) => `assistant-visitor:ip:${ip}`;
const VISITOR_SITE_KEY = 'assistant-visitor:all';

export interface VisitorAllowance {
  day: number;
  usedToday: number;
  /** Seconds until their window starts over. */
  retryAfter: number;
}

export type VisitorReservation =
  | ({ allowed: true; usageId: string } & VisitorAllowance)
  /** 'day' is this visitor's cap; 'site' is all visitors together; 'budget' the month's AI spend. */
  | ({ allowed: false; reason: 'day' | 'site' | 'budget' } & VisitorAllowance);

/**
 * Claims one assistant message for a visitor: the month's budget first, then
 * their own daily cap, then the cap all visitors share. Their own cap is
 * counted before the shared one so that someone over their cap can't use up
 * everyone else's by hammering the endpoint.
 */
export async function reserveVisitorMessage(admin: SupabaseClient, ip: string): Promise<VisitorReservation> {
  const limits = await getAiLimits(admin);
  const { day, site_day } = limits.visitor;
  const refused = (reason: 'day' | 'site' | 'budget', usedToday: number, retryAfter = 0): VisitorReservation => ({
    allowed: false, reason, day, usedToday, retryAfter,
  });

  // Throws if the usage tables can't be read: a visitor never asks unmetered.
  if ((await totalSpendThisMonth(admin)) >= limits.assistant_pause_usd) return refused('budget', 0);

  const own = await checkRateLimit(visitorKey(ip), day, VISITOR_WINDOW);
  if (!own.allowed) return refused('day', day, own.retryAfter);
  const usedToday = day - own.remaining;
  const site = await checkRateLimit(VISITOR_SITE_KEY, site_day, VISITOR_WINDOW);
  if (!site.allowed) return refused('site', usedToday, site.retryAfter);

  // The row that finishUsage fills in with the real cost. No user to attach it to.
  const { data, error } = await admin
    .from('ai_usage')
    .insert({ user_id: null, feature: 'assistant', model: ASSISTANT_MODEL, status: 'pending', meta: { visitor: true } })
    .select('id')
    .single();
  if (error || !data) throw new Error(`Couldn't check AI usage: ${error?.message ?? 'no row'}`);
  return { allowed: true, usageId: data.id as string, day, usedToday, retryAfter: own.retryAfter };
}

/** What a visitor has left, without counting a question. */
export async function visitorAllowance(admin: SupabaseClient, ip: string): Promise<VisitorAllowance> {
  const { day } = (await getAiLimits(admin)).visitor;
  const own = await peekRateLimit(visitorKey(ip), day, VISITOR_WINDOW);
  return { day, usedToday: day - own.remaining, retryAfter: own.retryAfter };
}

/**
 * Stops an admin AI tool (descriptions, mapping suggestions) once the month's
 * budget is spent. Before ai_features_migration.sql has run there is no usage
 * to measure, so admin tools keep working; the assistant never does without it.
 */
export async function ensureBudget(admin: SupabaseClient): Promise<void> {
  let spent: number;
  try {
    spent = await totalSpendThisMonth(admin);
  } catch (err) {
    if (err instanceof Error && isMissingSchema(err.message)) return;
    throw err;
  }
  const { monthly_budget_usd } = await getAiLimits(admin);
  if (spent >= monthly_budget_usd) {
    throw new AiError(`This month's AI budget ($${monthly_budget_usd}) is used up. It resets on the 1st.`, 402);
  }
}
