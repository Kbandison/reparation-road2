import type { Collection, CollectionRecord } from '@/lib/types';
import { getRecordTitle } from '@/lib/collections/helpers';

type ExplainCollection = Pick<Collection, 'slug' | 'name' | 'display_columns' | 'title_columns'>;

/**
 * The question behind "Explain this record". The pop-up assistant asks it as
 * soon as the button is pressed (Kevin, 2026-12-06): pressing a button that
 * says "explain" is the member choosing to spend a question.
 */
export function explainRecordQuestion(collection: ExplainCollection, record: CollectionRecord): string {
  const key = String(record.slug || record.id);
  return (
    `Explain this record: "${getRecordTitle(record, collection)}" in ${collection.name} ` +
    `(collection ${collection.slug}, record ${key}). ` +
    'What kind of document is it and why was it made? What does each field mean? What should I look for next?'
  );
}
