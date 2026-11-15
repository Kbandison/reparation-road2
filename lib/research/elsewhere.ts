import type { Collection } from '@/lib/types';
import { planColumns } from '@/lib/people-index/columns';
import { extractPeople } from '@/lib/people-index/extract';

/**
 * Ready-made searches on other sites for the person a record is about. These
 * are searches, not claims: each link opens the other site's own results for
 * the name, so nothing here can point at the wrong person.
 */

export interface OutsideSearch {
  site: string;
  /** What that site is good for, shown under its name. */
  about: string;
  url: string;
}

export interface OutsideSubject {
  name: string;
  given: string | null;
  surname: string | null;
  /** State, or the record's place as written. */
  place: string | null;
  year: number | null;
}

type RecordCollection = Pick<Collection, 'id' | 'table_name' | 'region' | 'era' | 'name' | 'title_columns'>;

/** Who to search for: the person the record is about, falling back to whoever it names with a surname. */
export function outsideSubject(record: Record<string, unknown>, collection: RecordCollection): OutsideSubject | null {
  if (!collection.table_name) return null;
  const people = extractPeople(record, collection, planColumns(Object.keys(record), collection.title_columns));
  const person =
    people.find((p) => (p.role === 'principal' || p.role === 'enslaved') && p.surname) ??
    people.find((p) => p.surname);
  // A first name alone ("Sam") finds nothing useful anywhere.
  if (!person?.surname) return null;
  return {
    name: person.full_name,
    given: person.given,
    surname: person.surname,
    place: person.state ?? (person.county ? `${person.county} County` : null),
    year: person.year,
  };
}

export function outsideSearches(subject: OutsideSubject): OutsideSearch[] {
  const { name, given, surname, place, year } = subject;
  const q = encodeURIComponent;
  const phrase = `"${name}"`;
  const withPlace = [phrase, place].filter(Boolean).join(' ');

  const familySearch = new URLSearchParams();
  if (given) familySearch.set('q.givenName', given);
  if (surname) familySearch.set('q.surname', surname);
  if (place) familySearch.set('q.anyPlace', place);
  if (year) {
    familySearch.set('q.anyDate.from', String(year - 10));
    familySearch.set('q.anyDate.to', String(year + 10));
  }

  const papers = new URLSearchParams({ andtext: name });
  if (year) {
    papers.set('date1', String(Math.max(1770, year - 10)));
    papers.set('date2', String(year + 40));
    papers.set('dateFilterType', 'yearRange');
  }

  return [
    { site: 'Google', about: 'The open web', url: `https://www.google.com/search?q=${q([withPlace, year].filter(Boolean).join(' '))}` },
    { site: 'Google Books', about: 'Printed histories and directories', url: `https://www.google.com/search?tbm=bks&q=${q(withPlace)}` },
    { site: 'FamilySearch', about: 'Census, vital and Freedmen’s Bureau records (free account)', url: `https://www.familysearch.org/search/record/results?${familySearch}` },
    { site: 'National Archives', about: 'Federal records catalog', url: `https://catalog.archives.gov/search?q=${q(phrase)}` },
    { site: 'Chronicling America', about: 'Historic newspapers, Library of Congress', url: `https://chroniclingamerica.loc.gov/search/pages/results/?${papers}` },
    { site: 'Internet Archive', about: 'Scanned books and documents', url: `https://archive.org/search?query=${q(phrase)}` },
  ];
}
