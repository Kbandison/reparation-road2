/** Reads a state and county out of a place as records write it: "Somerset Co., MD", "Jefferson County, Georgia". */

const STATES: Record<string, string[]> = {
  Alabama: ['AL', 'Ala'], Arkansas: ['AR', 'Ark'], Connecticut: ['CT', 'Conn'], Delaware: ['DE', 'Del'],
  Florida: ['FL', 'Fla'], Georgia: ['GA'], Illinois: ['IL', 'Ill'], Indiana: ['IN', 'Ind'], Kentucky: ['KY'],
  Louisiana: ['LA'], Maine: ['ME'], Maryland: ['MD'], Massachusetts: ['MA', 'Mass'], Michigan: ['MI', 'Mich'],
  Mississippi: ['MS', 'Miss'], Missouri: ['MO'], 'New Hampshire': ['NH'], 'New Jersey': ['NJ'],
  'New York': ['NY'], 'North Carolina': ['NC'], Ohio: ['OH'], Pennsylvania: ['PA', 'Penn', 'Penna'],
  'Rhode Island': ['RI'], 'South Carolina': ['SC'], Tennessee: ['TN', 'Tenn'], Texas: ['TX', 'Tex'],
  Vermont: ['VT'], 'West Virginia': ['WV'], Virginia: ['VA'], 'District of Columbia': ['DC'],
};

// Longest names first so "West Virginia" isn't read as "Virginia".
const STATE_NAMES = Object.keys(STATES).sort((a, b) => b.length - a.length);
const BY_NAME = new RegExp(`\\b(${STATE_NAMES.join('|')})\\b`, 'i');
const CANONICAL = new Map(STATE_NAMES.map((s) => [s.toLowerCase(), s]));

// Abbreviations only at the end of a place ("Cecil Co., MD", "Charleston, S.C."):
// elsewhere "Miss", "Mass", "IN" and "ME" are ordinary words.
const ABBREVIATIONS = new Map<string, string>();
for (const [state, list] of Object.entries(STATES)) for (const a of list) ABBREVIATIONS.set(a.toLowerCase(), state);
const AT_END = /,\s*([A-Za-z]{2,5}|[A-Z]\.\s?[A-Z]\.?)\.?\s*$/;

const COUNTY = /((?:[A-Z][\p{L}'.]*\s+){1,3})(?:County|Co\.?|Parish|District)(?![\p{L}])/u;

export interface ParsedPlace {
  state: string | null;
  county: string | null;
}

export function stateIn(text: string): string | null {
  const named = text.match(BY_NAME);
  if (named) return CANONICAL.get(named[1].toLowerCase()) ?? null;
  const end = text.match(AT_END);
  return end ? ABBREVIATIONS.get(end[1].replace(/[.\s]/g, '').toLowerCase()) ?? null : null;
}

export function parsePlace(text: string): ParsedPlace {
  const county = text.match(COUNTY);
  return {
    state: stateIn(text),
    county: county ? county[1].trim().toLowerCase() : null,
  };
}

/** A place reduced to lowercase words, for comparing places that aren't counties ("creek nation"). */
export function localityKey(text: string): string | null {
  const key = text.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return key.length >= 3 && /\p{L}{3}/u.test(key) ? key : null;
}

/** The first year a date value mentions, within the archive's range. */
export function yearIn(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const m = String(value).match(/(?<!\d)(1[5-9]\d{2})(?!\d)/);
  return m ? Number(m[1]) : null;
}
