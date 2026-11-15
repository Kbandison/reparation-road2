import type { Collection, CollectionRecord } from '@/lib/types';
import { getRecordTitle } from '@/lib/collections/helpers';

/**
 * A link that opens the assistant with a question about one record already
 * typed in. The member reads it and presses send, so it counts as one of
 * their questions only if they choose to ask it.
 */
export function explainRecordHref(collection: Pick<Collection, 'slug' | 'name' | 'display_columns' | 'title_columns'>, record: CollectionRecord): string {
  const key = String(record.slug || record.id);
  const ask =
    `Explain this record: "${getRecordTitle(record, collection)}" in ${collection.name} ` +
    `(collection ${collection.slug}, record ${key}). ` +
    'What kind of document is it and why was it made? What does each field mean? What should I look for next?';
  return `/assistant?${new URLSearchParams({ ask })}`;
}
