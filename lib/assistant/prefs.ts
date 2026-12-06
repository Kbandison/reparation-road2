'use client';

import { useSyncExternalStore } from 'react';

/**
 * How this browser wants the assistant character: hidden or not, tips or not,
 * and where it was dragged to. Kept in localStorage so it sticks, and shared
 * through one store so the character and the footer's "show" link agree.
 */
export interface AssistantPrefs {
  /** The character is put away entirely. */
  hidden: boolean;
  /** No unprompted speech-bubble tips. */
  tipsOff: boolean;
  /** Distance from the right and bottom edges, in px. Null = the default corner. */
  position: { right: number; bottom: number } | null;
}

const KEY = 'rr-assistant-prefs';
const DEFAULTS: AssistantPrefs = { hidden: false, tipsOff: false, position: null };
const listeners = new Set<() => void>();

// useSyncExternalStore needs the same object back while nothing has changed.
let cachedRaw: string | null | undefined;
let cached: AssistantPrefs = DEFAULTS;

function read(): AssistantPrefs {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    // Storage blocked: the defaults, for this visit.
  }
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<AssistantPrefs>) : {};
    const p = parsed.position;
    cached = {
      hidden: parsed.hidden === true,
      tipsOff: parsed.tipsOff === true,
      position: p && Number.isFinite(p.right) && Number.isFinite(p.bottom) ? { right: p.right, bottom: p.bottom } : null,
    };
  } catch {
    cached = DEFAULTS;
  }
  return cached;
}

export function setAssistantPrefs(change: Partial<AssistantPrefs>): void {
  const next = { ...read(), ...change };
  const raw = JSON.stringify(next);
  try {
    localStorage.setItem(KEY, raw);
  } catch {
    // Storage blocked: keep the change in memory so this visit still honors it.
  }
  cachedRaw = raw;
  cached = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab changed them.
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * The preferences, or null on the server and during hydration: nothing that
 * depends on them (the character itself) renders until the browser has them,
 * so someone who hid it never sees it flash.
 */
export function useAssistantPrefs(): AssistantPrefs | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
