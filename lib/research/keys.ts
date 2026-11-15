/**
 * Shared by the browser and the server: how a search is keyed so that two
 * members typing "Wm  Pinckard" and "wm pinckard" count as the same search.
 */
export function searchKey(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 200);
}

/** Searches shorter than this say nothing about what someone is researching. */
export const MIN_SEARCH_LENGTH = 3;
