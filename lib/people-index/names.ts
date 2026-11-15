import { soundex } from '@/lib/names/variants';

/**
 * Reads the people out of a name field as old records write them:
 * "FROST, CATO", "DAILEY / DAILY / DAYLE, LONDON", "Ceaser (Negro)",
 * "Thomas Turpin & Ben Bailey", "Col. Winslow", "John Utley Estate".
 */

export interface ParsedName {
  /** The name as written, tidied. */
  full: string;
  given: string | null;
  /** The surname, then any alternate spellings the record gives. */
  surnames: string[];
}

export interface ParseOptions {
  /** What a lone word is: a first name ("Sam") or a surname ("Winslow"). */
  singleWord: 'given' | 'surname';
  /** The field lists several people, so "Tom, Kate" is two people, not "Kate Tom". */
  list?: boolean;
}

// Words that describe a person or stand in for one, never part of a name.
const DESCRIPTORS = new Set([
  'negro', 'negroe', 'negroes', 'negress', 'free', 'black', 'white', 'colored', 'coloured', 'mulatto',
  'mulattoe', 'indian', 'slave', 'slaves', 'enslaved', 'servant', 'a', 'an', 'the', 'of', 'half',
  'principal', 'chief', 'man', 'woman', 'boy', 'girl', 'child', 'infant', 'person', 'old', 'young',
  'estate', 'est', 'heirs', 'heir', 'decd', 'deceased', 'late', 'widow', 'wid', 'alias', 'born',
  'unknown', 'unk', 'illegible', 'unnamed', 'men', 'women', 'boys', 'girls', 'children', 'infants',
]);

// Titles: stripped, and a lone word after one is a surname ("Mr. Ennalls").
const TITLES = new Set([
  'mr', 'mrs', 'miss', 'ms', 'messrs', 'dr', 'doctor', 'col', 'colonel', 'capt', 'captain', 'gen', 'general',
  'lt', 'lieut', 'lieutenant', 'maj', 'major', 'sgt', 'rev', 'reverend', 'hon', 'gov', 'governor', 'judge',
  'esq', 'esqr', 'esquire', 'sir', 'madam', 'madame', 'mme',
]);

const SUFFIXES = new Set(['jr', 'sr', 'junr', 'senr', 'jun', 'sen', 'junior', 'senior', 'ii', 'iii', 'iv']);

// A firm or institution, not a person.
const ORGANISATION = /\b(company|co|sons|bros|brothers|works|bank|firm|church|society|plantation|county|state|government)\b/i;

// The whole value says there is no name.
const NO_NAME = /^(unknown|unk|illegible|not\s+(named|given|stated|known|legible)|no\s+name|none|null|nan|n\s*\/?\s*a|unnamed.*|blank|same|ditto|do)$/i;

// Surname particles that belong with the word after them.
const PARTICLES = new Set(['de', 'del', 'della', 'la', 'le', 'du', 'van', 'von', 'der', 'den', 'st', 'da', 'dos', 'das', 'do', 'di']);

/** True when a field's value stands for "no name recorded". */
export function isNoName(value: string): boolean {
  return NO_NAME.test(value.replace(/[()\[\].]/g, '').trim());
}

/** Lowercase letters only, accents removed: the form names are compared in. */
export function nameKey(word: string): string {
  return word.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
}

function words(text: string): string[] {
  return text.split(/\s+/).map((w) => w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')).filter(Boolean);
}

/** Drops quote marks, brackets and question marks a transcriber added, keeping apostrophes inside names. */
function tidy(value: string): string {
  return value
    .replace(/[‘’ʼ`]/g, "'")
    // Square brackets are a transcriber's aside, read like parentheses.
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/[“”"{}?*_=<>]/g, ' ')
    .replace(/(^|[^\p{L}])'+|'+(?=[^\p{L}]|$)/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function isDescription(text: string): boolean {
  const parts = words(text);
  if (parts.length === 0) return true;
  // Prose ("a free negro", "in right of his wife") rather than a capitalised name.
  if (parts.some((w) => DESCRIPTORS.has(nameKey(w)))) return true;
  return parts.length > 4 || parts.some((w) => w[0] !== w[0].toUpperCase());
}

/** One person's name, after it has been separated from any others in the field. */
function parsePerson(text: string, singleWord: ParseOptions['singleWord'], surnameFirst: boolean): ParsedName | null {
  let surnamePart: string | null = null;
  let rest = text;
  if (surnameFirst) {
    const comma = text.indexOf(',');
    surnamePart = text.slice(0, comma);
    rest = text.slice(comma + 1);
  }

  let titled = false;
  const kept = words(rest).filter((w) => {
    const key = nameKey(w);
    if (!key) return false;
    if (TITLES.has(key)) {
      titled = true;
      return false;
    }
    return !DESCRIPTORS.has(key) && !SUFFIXES.has(key);
  });

  let given: string | null = null;
  let surnames: string[] = [];

  if (surnamePart !== null) {
    surnames = surnamePart.split('/').map((s) => words(s).join(' ')).filter(Boolean);
    given = kept[0] ?? null;
  } else if (kept.length === 1) {
    if (titled || singleWord === 'surname') surnames = kept[0].split('/').filter(Boolean);
    else given = kept[0];
  } else if (kept.length > 1) {
    given = kept[0];
    const last = kept[kept.length - 1];
    const before = kept.length > 2 ? kept[kept.length - 2] : null;
    // "Peter De Saussure" is surname "De Saussure", not "Saussure".
    const base = before && PARTICLES.has(nameKey(before)) ? `${before} ${last}` : last;
    surnames = base.split('/').filter(Boolean);
  }

  if (!given && surnames.length === 0) return null;
  // Written given-name-first whichever way the record has it.
  const full = (surnameFirst ? [...kept, surnames[0]] : kept).filter(Boolean).join(' ');
  return { full: full || text.trim(), given, surnames };
}

// "Bowers, John" and "DAILEY / DAILY, LONDON": one name (with any alternates)
// before the only comma. Mirrors SURNAME_FIRST in family-tree/variant-matching.
const SURNAME_FIRST = /^\s*[\p{L}'-]+(\s*\/\s*[\p{L}'-]+)*\s*,[^,]+$/u;

const BETWEEN_PEOPLE = /[,;&|]|\band\b|\bwith\b/i;

/** Every person named in one field. */
export function parseNameField(value: string, options: ParseOptions): ParsedName[] {
  const people: ParsedName[] = [];
  // Slave Voyages lists people as "Captain: Souza, Manoel|Investor: Rocha, Joaquim".
  for (const segment of value.split('|')) {
    let text = tidy(segment.replace(/^\s*[\p{L} ]{3,20}:\s*/u, ''));
    if (!text || NO_NAME.test(text.replace(/[().]/g, '').trim())) continue;

    // Parentheses hold a description ("(Negro)"), another spelling of the
    // surname ("Cullendon (Crittendon)") or a second person ("(Philip Martin)").
    const asides: string[] = [];
    text = text.replace(/\(([^)]*)\)?/g, (_, inner: string) => {
      asides.push(inner.trim());
      return ' ';
    }).replace(/\s+/g, ' ').trim();

    // "Mr. Lynch of Lynchburg, Va." and "Estate of John Smith": keep the person.
    text = text.replace(/^(estate|heirs|widow|executors?|exors?|administrators?)\s+of\s+/i, '').replace(/\s+of\s+.*$/, '');

    if (ORGANISATION.test(text)) continue;

    const surnameFirst = !options.list && SURNAME_FIRST.test(text);
    const pieces = surnameFirst ? [text] : text.split(BETWEEN_PEOPLE);
    const parsed = pieces
      .map((p) => p.trim())
      .filter((p) => p && !NO_NAME.test(p))
      .map((p) => parsePerson(p, options.singleWord, surnameFirst))
      .filter((p): p is ParsedName => p !== null);

    for (const aside of asides) {
      if (isDescription(aside)) continue;
      const asideWords = words(aside);
      const main = parsed[parsed.length - 1];
      if (asideWords.length === 1 && main?.given && main.surnames.length > 0) main.surnames.push(asideWords[0]);
      else {
        const other = parsePerson(aside, options.singleWord, SURNAME_FIRST.test(aside));
        if (other) parsed.push(other);
      }
    }
    people.push(...parsed);
  }
  return people;
}

/** Index keys for a parsed name; null when a part is missing or too short to compare. */
export function keysFor(given: string | null, surname: string | null) {
  const givenKey = given ? nameKey(given) : '';
  const surnameKey = surname ? nameKey(surname) : '';
  return {
    given_key: givenKey || null,
    surname_key: surnameKey.length >= 2 ? surnameKey : null,
    surname_sx: surnameKey.length >= 4 ? soundex(surnameKey) : null,
  };
}

const NAMED = "((?:(?:[A-Z][\\p{L}'.]*|de|la|van)\\s+){0,3}[A-Z][\\p{L}'.]*)";
const ENSLAVER_IN_TEXT = new RegExp(`\\b(?:slaves?|property|servants?)\\s+of\\s+${NAMED}`, 'gu');
const RELATIVE_IN_TEXT = new RegExp(
  `\\b(?:son|daughter|child|children|wife|husband|widow|brother|sister|mother|father|grandson|granddaughter|niece|nephew)\\s+of\\s+${NAMED}`,
  'giu',
);

/** People a remarks field names in passing: "Slave of Emanuel Solano", "Child of Suckey Carter". */
export function namesInRemarks(text: string): { name: string; role: 'enslaver' | 'relative' }[] {
  const found: { name: string; role: 'enslaver' | 'relative' }[] = [];
  for (const m of text.matchAll(ENSLAVER_IN_TEXT)) found.push({ name: m[1], role: 'enslaver' });
  for (const m of text.matchAll(RELATIVE_IN_TEXT)) {
    // The keyword is matched in any case ("Son of"), the name must be capitalised.
    if (/^[A-Z]/.test(m[1])) found.push({ name: m[1], role: 'relative' });
  }
  return found;
}
