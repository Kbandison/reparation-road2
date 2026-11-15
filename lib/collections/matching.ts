import type { SupabaseClient } from '@supabase/supabase-js';
import type { Collection } from '@/lib/types';
import { getRecordTitle } from '@/lib/collections/helpers';
import { getColumnTypes } from '@/lib/import/table-schema';

// The text search the family tree's archive suggestions used before the people
// index (lib/people-index), and still fall back to until that index is built.
// Related Records no longer use it.

export interface MatchValues {
  nameTokens: string[];
  locations: string[];
  dates: string[];
}

export interface ScoredResult {
  id: string;
  slug: string;
  name: string;
  collectionSlug: string;
  collectionName: string;
  tableName: string;
  matchReasons: string[];
  score: number;
}

// Column types a text pattern (ILIKE) can run against.
const TEXT_TYPES = new Set(['text', 'character varying', 'character', 'citext']);

/**
 * Double-quotes a column name or value for a PostgREST filter or select list.
 * Unquoted, a comma or parenthesis in a value ("Warren County, Georgia") breaks
 * the whole filter, and spaces in a column name ("Entry Type") are dropped.
 */
export function quoted(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export async function searchCandidateCollection(
  supabase: SupabaseClient,
  candidate: Collection,
  matchValues: MatchValues,
  maxResults: number
): Promise<ScoredResult[]> {
  if (!candidate.table_name) return [];

  // The table's real columns: collection settings can name a column the table
  // doesn't have, and a table may lack a slug (or an id, which a match needs).
  const columns = await getColumnTypes(candidate.table_name).catch(() => null);
  if (!columns?.has('id')) return [];

  const searchCols = (
    candidate.search_columns?.length
      ? candidate.search_columns
      : candidate.display_columns?.slice(0, 3) || []
  ).filter((c) => columns.has(c));
  // Number and date columns can't take a text pattern, so they aren't filtered on.
  const textCols = searchCols.filter((c) => TEXT_TYPES.has(columns.get(c) ?? ''));

  if (textCols.length === 0) return [];

  // Build OR filter from every name token and a couple of locations. Using
  // every token (not just the first 3) means a record with a matching last
  // name in a longer source name still surfaces.
  const orParts: string[] = [];
  for (const token of matchValues.nameTokens) {
    for (const col of textCols) {
      orParts.push(`${quoted(col)}.ilike.${quoted(`%${token}%`)}`);
    }
  }
  for (const loc of matchValues.locations.slice(0, 2)) {
    for (const col of textCols) {
      orParts.push(`${quoted(col)}.ilike.${quoted(`%${loc}%`)}`);
    }
  }

  if (orParts.length === 0) return [];

  const selectCols = [
    'id',
    ...(columns.has('slug') ? ['slug'] : []),
    ...new Set([
      ...searchCols,
      ...(candidate.display_columns || []).slice(0, 3).filter((c) => columns.has(c)),
    ]),
  ].map(quoted).join(',');

  try {
    let query = supabase
      .from(candidate.table_name)
      .select(selectCols)
      // Pull a generous pool to score from. Scoring then trims to maxResults.
      .or(orParts.join(','))
      .limit(Math.max(maxResults * 6, 50));

    if (candidate.discriminator_column && candidate.discriminator_value) {
      query = query.ilike(candidate.discriminator_column, candidate.discriminator_value);
    }

    const { data, error } = await query;
    if (error || !data) return [];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data as any[]).map((row) => {
      const reasons: string[] = [];
      let score = 0;

      // Count distinct name tokens that appeared in any searched column.
      const tokenHits = new Set<string>();
      for (const token of matchValues.nameTokens) {
        for (const col of searchCols) {
          const val = row[col];
          if (val && typeof val === 'string' && val.toLowerCase().includes(token)) {
            tokenHits.add(token);
            break;
          }
        }
      }
      if (tokenHits.size > 0) {
        // 3 points per matched token + 5-point bonus once 2+ tokens match
        // (so a record matching first AND last name is clearly preferred over
        // one that only shares a common first name).
        score += tokenHits.size * 3;
        if (tokenHits.size >= 2) score += 5;
        reasons.push(
          tokenHits.size >= matchValues.nameTokens.length && matchValues.nameTokens.length > 1
            ? 'Full name match'
            : tokenHits.size >= 2
            ? 'Name match'
            : 'Similar name',
        );
      }

      // Location matches
      for (const loc of matchValues.locations) {
        for (const col of searchCols) {
          const val = row[col];
          if (val && typeof val === 'string' && val.toLowerCase().includes(loc.toLowerCase())) {
            reasons.push(`Same ${col.replace(/_/g, ' ')}`);
            score += 2;
            break;
          }
        }
      }

      const name = getRecordTitle(row, candidate);

      return {
        id: row.id,
        slug: row.slug || row.id,
        name,
        collectionSlug: candidate.slug,
        collectionName: candidate.name,
        tableName: candidate.table_name!,
        matchReasons: [...new Set(reasons)],
        score,
      };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults);
  } catch {
    return [];
  }
}
