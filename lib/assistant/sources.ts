import type { ChatPart } from './types';

/**
 * The sources behind an assistant answer, worked out from what the answer
 * actually did: the records and collections it read in full, and everything
 * it linked or cited. Nothing here is the model's own claim about its
 * sources, so a source can't be invented.
 *
 * Safe to import from client components.
 */

export interface Source {
  /** Where it opens: a path on this site, or an outside address. */
  url: string;
  title: string;
  kind: 'record' | 'collection' | 'web';
  /** The record's collection, or the outside page's site. */
  detail: string | null;
  /** The answer also read the AI transcription of this record's scanned page. */
  transcription?: boolean;
}

/**
 * The link text the server writes after a passage Claude cited from a web
 * page: `[†](url)`. The chat draws it as a numbered marker, not a link.
 */
export const CITE_MARK = '†';

/** A citation marker for one web page, as markdown appended to the answer. */
export function citationMark(url: string): string {
  // Parentheses would end the markdown link early.
  return ` [${CITE_MARK}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20')})`;
}

const SITE_HOSTS = new Set(['reparationroad.org', 'www.reparationroad.org']);

/**
 * One spelling per address, so a link in the answer finds the tool result it
 * came from: this site's pages as a path, outside pages as a full address.
 * Null for anything that isn't a web address.
 */
export function sourceKey(url: string): string | null {
  try {
    const parsed = new URL(url.trim(), 'https://reparationroad.org');
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (SITE_HOSTS.has(parsed.hostname)) return `${parsed.pathname}${parsed.search}`;
    return parsed.href.replace(/\(/g, '%28').replace(/\)/g, '%29');
  } catch {
    return null;
  }
}

const isOutside = (key: string) => /^https?:\/\//.test(key);
const isArchivePage = (key: string) => key.startsWith('/collection/');

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj).filter((x): x is Record<string, unknown> => x !== null) : []);

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * Everything the tools returned that an answer could point at, by address,
 * plus the ones the assistant read in full (`read`), in the order it read them.
 */
function collect(parts: ChatPart[]) {
  const known = new Map<string, Source>();
  const read: string[] = [];
  const add = (source: Source, wasRead = false) => {
    const key = sourceKey(source.url);
    if (!key) return;
    const earlier = known.get(key);
    // A later, fuller look at the same page (a search hit, then the record itself) wins.
    if (!earlier || wasRead) known.set(key, { ...earlier, ...source });
    if (wasRead && !read.includes(key)) read.push(key);
  };
  const record = (r: Record<string, unknown>, collection: string | null) => {
    const url = str(r.detail_url);
    if (url) add({ url, title: str(r.title) ?? str(r.name) ?? 'Record', kind: 'record', detail: collection ?? str(r.collection_name) });
  };

  for (const part of parts) {
    if (part.type !== 'tool' || part.state !== 'done') continue;
    const out = obj(part.output);
    if (!out) continue;
    switch (part.name) {
      case 'search_archive':
        for (const g of list(out.groups)) {
          const collection = str(g.collection_name);
          for (const r of list(g.records)) record(r, collection);
          for (const p of list(g.scanned_pages)) {
            const url = str(p.detail_url);
            if (url) add({ url, title: 'Scanned page', kind: 'record', detail: collection, transcription: true });
          }
          const url = str(g.collection_url);
          if (url && collection) add({ url, title: collection, kind: 'collection', detail: null });
        }
        break;
      case 'get_record': {
        const r = obj(out.record);
        const url = r && str(r.detail_url);
        if (r && url) {
          add({ url, title: str(r.title) ?? 'Record', kind: 'record', detail: str(obj(out.collection)?.name), transcription: Boolean(out.page_transcription) }, true);
        }
        break;
      }
      case 'get_collection_info': {
        const slug = str(out.slug);
        if (slug) add({ url: `/collection/${slug}`, title: str(out.name) ?? slug, kind: 'collection', detail: 'Collection description' }, true);
        break;
      }
      case 'search_collections':
      case 'list_collections':
        for (const c of list(out.results)) {
          const slug = str(c.slug);
          if (slug) add({ url: `/collection/${slug}`, title: str(c.name) ?? slug, kind: 'collection', detail: 'Collection description' });
        }
        break;
      case 'get_related_records':
      case 'list_my_bookmarks':
        for (const r of list(out.results)) record(r, null);
        break;
      case 'list_my_family_tree':
        for (const p of list(out.people)) {
          const linked = obj(p.linked_record);
          if (linked) record(linked, null);
        }
        for (const r of list(out.suggested_records)) record(r, null);
        break;
      case 'web_search':
        for (const r of list(out.results)) {
          const url = str(r.url);
          if (url) add({ url, title: str(r.title) ?? hostOf(url) ?? url, kind: 'web', detail: hostOf(url) });
        }
        break;
    }
  }
  return { known, read };
}

const MARKDOWN_LINK = /\[([^\]]*)\]\(([^)\s]+)\)/g;
const HTML_LINK = /<a\s[^>]*?href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;

/**
 * Answers that draw on web pages sometimes come back with HTML links, which
 * the chat's markdown would print as raw tags. Rewrites them as markdown
 * links, so they render and count as sources like any other link.
 */
export function normalizeLinks(text: string): string {
  return text.replace(HTML_LINK, (_, href: string, label: string) => {
    const words = label.replace(/<[^>]+>/g, '').replace(/[[\]]/g, '').trim();
    return `[${words || href}](${href.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20')})`;
  });
}

/**
 * An answer's sources, numbered in this order: what it read in full, then
 * what it linked or cited, as each first appears. A link the tools never
 * returned still counts if it points at an archive page or an outside one.
 */
export function sourcesFor(parts: ChatPart[]): Source[] {
  const { known, read } = collect(parts);
  const order = [...read];
  const extra = new Map<string, Source>();

  for (const part of parts) {
    if (part.type !== 'text') continue;
    for (const [, label, href] of normalizeLinks(part.text).matchAll(MARKDOWN_LINK)) {
      const key = sourceKey(href);
      if (!key || order.includes(key)) continue;
      if (known.has(key)) order.push(key);
      else if (isOutside(key)) {
        extra.set(key, { url: key, title: label === CITE_MARK ? hostOf(key) ?? key : label, kind: 'web', detail: hostOf(key) });
        order.push(key);
      } else if (isArchivePage(key)) {
        extra.set(key, { url: key, title: label || 'Archive page', kind: key.includes('record=') ? 'record' : 'collection', detail: null });
        order.push(key);
      }
      // Other pages of this site (sign up, membership) are directions, not sources.
    }
  }
  return order.map((key) => known.get(key) ?? extra.get(key)!);
}

/** The number each source's marker carries in the answer, by address. */
export function sourceNumbers(sources: Source[]): Map<string, number> {
  const numbers = new Map<string, number>();
  sources.forEach((s, i) => {
    const key = sourceKey(s.url);
    if (key) numbers.set(key, i + 1);
  });
  return numbers;
}

/** Every source used across a conversation, each once, in first-use order. */
export function conversationSources(perAnswer: Source[][]): Source[] {
  const seen = new Map<string, Source>();
  for (const sources of perAnswer) {
    for (const s of sources) {
      const key = sourceKey(s.url);
      if (key && !seen.has(key)) seen.set(key, s);
    }
  }
  return [...seen.values()];
}
