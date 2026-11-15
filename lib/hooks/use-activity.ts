'use client';

import { useState, useEffect, useCallback } from 'react';
import { MIN_SEARCH_LENGTH, searchKey } from '@/lib/research/keys';

export interface ActivityItem {
  type: 'collection' | 'subcollection' | 'record';
  slug: string;
  name: string;
  collectionSlug?: string;
  collectionName?: string;
  parentSlug?: string;
  parentName?: string;
  timestamp: number;
}

const STORAGE_KEY = 'rr-recent-activity';
const MAX_ITEMS = 50;

function getStoredActivity(): ActivityItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveActivity(items: ActivityItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    // storage full or unavailable
  }
}

/** Best-effort: tracking never interrupts what the visitor is doing. */
function report(body: Record<string, unknown>, onLeave = false) {
  if (typeof window === 'undefined') return;
  try {
    const json = JSON.stringify(body);
    // A report sent as the page is left has to survive the page going away.
    if (onLeave && navigator.sendBeacon) {
      navigator.sendBeacon('/api/assistant/activity', new Blob([json], { type: 'application/json' }));
      return;
    }
    fetch('/api/assistant/activity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: json,
      keepalive: true,
    }).catch(() => {
      /* swallow */
    });
  } catch {
    /* swallow */
  }
}

export function trackActivity(item: Omit<ActivityItem, 'timestamp'>) {
  // Client-side history (also drives the Recent Activity widget).
  const items = getStoredActivity();
  const key = `${item.type}:${item.slug}`;
  const filtered = items.filter((i) => `${i.type}:${i.slug}` !== key);
  filtered.unshift({ ...item, timestamp: Date.now() });
  saveActivity(filtered);

  // Server-side mirror for signed-in visitors (the endpoint ignores anyone
  // signed out): the assistant's suggestions, and "others researching this".
  report({
    type: item.type,
    target_slug: item.slug,
    target_name: item.name,
    collection_slug: item.collectionSlug ?? null,
    parent_slug: item.parentSlug ?? null,
  });
}

/** A search someone ran, keyed so the same words in any case or spacing count as one search. */
export function trackSearch(query: string) {
  const key = searchKey(query);
  if (key.length < MIN_SEARCH_LENGTH) return;
  report({ type: 'search', target_slug: key, target_name: query.trim().slice(0, 200) });
}

/** Reading time on a record, added to its existing activity row. */
export function trackTime(item: { slug: string; collectionSlug?: string }, seconds: number, onLeave = false) {
  if (seconds < 1) return;
  report({ type: 'record', target_slug: item.slug, collection_slug: item.collectionSlug ?? null, seconds: Math.round(seconds) }, onLeave);
}

export function useRecentActivity() {
  const [items, setItems] = useState<ActivityItem[]>([]);

  useEffect(() => {
    setItems(getStoredActivity());
  }, []);

  const clearActivity = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setItems([]);
  }, []);

  return { items, clearActivity };
}
