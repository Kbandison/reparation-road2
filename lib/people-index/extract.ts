import type { Collection } from '@/lib/types';
import type { ColumnPlan } from './columns';
import { isNoName, keysFor, namesInRemarks, parseNameField, type ParsedName } from './names';
import { localityKey, parsePlace, stateIn, yearIn } from './places';
import type { IndexedPerson, PersonRole } from './types';

// A record naming more people than this is a list of a crowd, not of connections.
const MAX_PEOPLE = 12;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

interface RecordContext {
  state: string | null;
  county: string | null;
  locality: string | null;
  year: number | null;
}

type ContextSource = Pick<Collection, 'region' | 'era' | 'name'>;

// Eras short enough to date a record that carries no date of its own.
const ERA_YEAR: Record<string, number> = { revolutionary: 1780, 'civil-war': 1863, reconstruction: 1870 };

/** Where and when a record is from. */
export function recordContext(
  record: Record<string, unknown>,
  plan: ColumnPlan,
  collection: ContextSource,
): RecordContext {
  let state: string | null = null;
  let county: string | null = null;
  let locality: string | null = null;
  for (const column of plan.places) {
    const value = text(record[column]);
    if (!value || value === '-') continue;
    const parsed = parsePlace(value);
    state ??= parsed.state;
    // A column called "county" holds the bare name ("spotsylvania").
    county ??= parsed.county ?? (/^county$/i.test(column) ? value.toLowerCase() : null);
    locality ??= localityKey(value);
  }
  // Single-state collections often leave the state out of every row.
  state ??= collection.region ? stateIn(collection.region) : null;

  let year: number | null = null;
  for (const column of plan.dates) {
    year = yearIn(record[column]);
    if (year) break;
  }
  // No date on the row: the collection's own ("... 1790") or its era's.
  year ??= yearIn(collection.name) ?? (collection.era ? ERA_YEAR[collection.era] ?? null : null);
  return { state, county, locality, year };
}

type CollectionRef = Pick<Collection, 'id' | 'table_name'> & ContextSource;

/** Every person a record names, as rows for the index. */
export function extractPeople(
  record: Record<string, unknown>,
  collection: CollectionRef,
  plan: ColumnPlan,
): IndexedPerson[] {
  const recordId = record.id;
  if (!collection.table_name || recordId === null || recordId === undefined) return [];

  const context = recordContext(record, plan, collection);
  const rows: IndexedPerson[] = [];
  const seen = new Set<string>();
  let personNo = 0;

  const add = (parsed: ParsedName, role: PersonRole, sourceColumn: string) => {
    if (personNo >= MAX_PEOPLE) return;
    // One row per spelling of the surname, or one row for a first name alone.
    const surnames = parsed.surnames.length > 0 ? parsed.surnames : [null];
    let added = false;
    for (const surname of surnames) {
      const keys = keysFor(parsed.given, surname);
      if (!keys.given_key && !keys.surname_key) continue;
      const identity = `${keys.given_key}|${keys.surname_key}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      rows.push({
        collection_id: collection.id,
        table_name: collection.table_name!,
        record_id: String(recordId),
        person_no: personNo,
        role,
        source_column: sourceColumn,
        // An alternate spelling is shown under its own spelling.
        full_name: (surname === surnames[0] ? parsed.full : [parsed.given, surname].filter(Boolean).join(' ')).slice(0, 200),
        given: parsed.given,
        surname,
        ...keys,
        ...context,
      });
      added = true;
    }
    if (added) personNo++;
  };

  for (const name of plan.names) {
    // "Unknown" in one half of a split name leaves the other half usable.
    const half = (column: string) => {
      const value = text(record[column]);
      return isNoName(value) ? '' : value;
    };
    const first = name.surnameColumn ? half(name.column) : text(record[name.column]);
    const last = name.surnameColumn ? half(name.surnameColumn) : '';
    // An enslaver or buyer is written with a surname; a lone word for anyone else is a first name.
    const singleWord = name.role === 'enslaver' || name.role === 'buyer' ? 'surname' : 'given';
    if (name.surnameColumn) {
      // Joined given-name-first so the two halves parse as one name.
      for (const p of parseNameField(`${first} ${last}`.trim(), { singleWord: first ? 'given' : 'surname' })) {
        add(p, name.role, name.column);
      }
    } else if (first) {
      for (const p of parseNameField(first, { singleWord, list: name.list })) add(p, name.role, name.column);
    }
  }

  for (const column of plan.remarks) {
    const value = text(record[column]);
    if (!value) continue;
    for (const { name, role } of namesInRemarks(value)) {
      for (const p of parseNameField(name, { singleWord: role === 'enslaver' ? 'surname' : 'given' })) add(p, role, column);
    }
  }

  // A record that names an enslaver is about someone held in slavery, which
  // matters when their name turns up as an enslaver's somewhere else.
  if (rows.some((r) => r.role === 'enslaver')) {
    for (const r of rows) if (r.role === 'principal') r.role = 'enslaved';
  }

  return rows;
}
