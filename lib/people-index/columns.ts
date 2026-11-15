import type { PersonRole } from './types';

/**
 * Works out, from a table's column names, which columns name people (and in
 * what role), which give the place and which the date. Collections are created
 * by imports, so nothing here is tied to a particular table.
 */

export interface NameColumn {
  role: PersonRole;
  /** A column holding whole names, or the first-name half of a pair. */
  column: string;
  /** The surname half when a name is split over two columns. */
  surnameColumn?: string;
  /** The column lists several people. */
  list: boolean;
}

export interface ColumnPlan {
  names: NameColumn[];
  /** Free-text columns that mention people in passing ("Slave of ..."). */
  remarks: string[];
  /** Best first. */
  places: string[];
  dates: string[];
  /** Every column the plan reads, for a narrow select. */
  all: string[];
}

// Never people: sponsors and ministers appear on hundreds of unrelated records.
const NOT_A_PERSON = /spon|minister|captured|vessel|ship|agent|alternate|residence|regiment|count$|^total|number|^no_|_no$|date|year|age|sex|gender|color|complexion/;

const ROLES: [RegExp, PersonRole][] = [
  [/enslaver|slave_?owner|owners?_?name|^owners?$|^master|in_possession_of|by_whom_(enslaved|claimed|owned|held)|emancipated_by|manumitted_by/, 'enslaver'],
  [/to_whom_sold|sold_to|purchaser|buyer|bought_by/, 'buyer'],
  [/^enslaved/, 'enslaved'],
  [/guardian|witness|employer/, 'associate'],
  [/father|mother|parent|spouse|wife|husband/, 'relative'],
  [/dependents?|household_members?/, 'household'],
  [/^(name|full_?name|soldier_?name|head_of_(family|household)|recipient_?name|principal_?name|person_?name|child|first_?name|given_?names?)$/, 'principal'],
];

const SURNAME_HALF = /^(.*?)_?(last_presumed_last|presumed_last|last_name|surname|last)$/;
const REMARKS = /^(remarks?|notes?|connexions|description|comments?)$/;
const PLACE = /county|state|city|town|location|parish|district|residence|place|where|nativity|migrating|traveling|origin|born/;
const NOT_A_PLACE = /date|when|name|enslaver|church|status|month|percent|outcome|duration|price|crew|tonnage|flag|rig_/;
const DATE = /date|year/;
// The row's own bookkeeping, not the record's date.
const BOOKKEEPING = /^(created|updated|imported)_at$/;

function roleOf(column: string): PersonRole | null {
  if (NOT_A_PERSON.test(column)) return null;
  for (const [pattern, role] of ROLES) if (pattern.test(column)) return role;
  return null;
}

/** Residence and location say where the person lived; birthplaces and destinations say less. */
function placeRank(column: string): number {
  if (/residence/.test(column)) return 0;
  if (/born|nativity|birth|origin|from|where|migrating|traveling/.test(column)) return 3;
  if (/^state$|_state$/.test(column)) return 2;
  return 1;
}

export function planColumns(columns: string[], titleColumns?: string[] | null): ColumnPlan {
  // Compared lowercase with spaces as underscores: a few tables keep the
  // spreadsheet's own headings ("Entry Type", "Parents").
  const byKey = new Map(columns.map((c) => [c.toLowerCase().replace(/[^a-z0-9]+/g, '_'), c]));
  const used = new Set<string>();
  const names: NameColumn[] = [];

  // Names split over two columns: first_name + last_name, child + child_s_last_name,
  // mother_s_first + mother_s_last_presumed_last.
  for (const [key, column] of byKey) {
    const half = key.match(SURNAME_HALF);
    if (!half) continue;
    if (NOT_A_PERSON.test(key)) {
      used.add(key);
      continue;
    }
    const prefix = half[1];
    const givenKey = [
      prefix ? `${prefix}_first` : 'first',
      prefix ? `${prefix}_first_name` : 'first_name',
      prefix ? `${prefix}_given` : 'given_name',
      prefix,
      prefix.replace(/_s$/, ''),
    ].find((k) => k && k !== key && byKey.has(k));
    if (!givenKey) continue;
    const role = roleOf(key) ?? roleOf(givenKey) ?? 'principal';
    names.push({ role, column: byKey.get(givenKey)!, surnameColumn: column, list: false });
    used.add(key).add(givenKey);
  }

  for (const [key, column] of byKey) {
    if (used.has(key)) continue;
    const role = roleOf(key);
    if (!role) continue;
    names.push({ role, column, list: role === 'household' || /persons$|parents$|dependents$|s_names$/.test(key) });
    used.add(key);
  }

  // A collection whose records are titled by a column this didn't recognise.
  if (!names.some((n) => n.role === 'principal' || n.role === 'enslaved')) {
    for (const column of titleColumns ?? []) {
      const key = column.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      if (byKey.has(key) && !used.has(key) && !NOT_A_PERSON.test(key) && !PLACE.test(key)) {
        names.push({ role: 'principal', column: byKey.get(key)!, list: false });
        used.add(key);
      }
    }
  }

  const rest = [...byKey].filter(([key]) => !used.has(key) && !BOOKKEEPING.test(key));
  const remarks = rest.filter(([key]) => REMARKS.test(key)).map(([, c]) => c);
  const places = rest
    .filter(([key]) => PLACE.test(key) && !NOT_A_PLACE.test(key))
    .sort(([a], [b]) => placeRank(a) - placeRank(b))
    .map(([, c]) => c);
  const dates = rest
    .filter(([key]) => DATE.test(key))
    // The date of the record before a birth or death date.
    .sort(([a], [b]) => Number(/birth|death|born|died/.test(a)) - Number(/birth|death|born|died/.test(b)))
    .map(([, c]) => c);

  const all = [...new Set([
    ...names.flatMap((n) => [n.column, ...(n.surnameColumn ? [n.surnameColumn] : [])]),
    ...remarks, ...places, ...dates,
  ])];
  return { names, remarks, places, dates, all };
}
