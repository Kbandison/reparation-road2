/**
 * The people index: one row for every person named in an archive record, so a
 * person can be found across every collection with one indexed lookup instead
 * of a text search through each table. Related Records and the family tree's
 * archive suggestions both read it. Tables: related_records_people_index.sql.
 */

/** How a record names someone. */
export type PersonRole =
  /** Who the record is about. */
  | 'principal'
  /** Listed as enslaved (the Virginia order books' enslaved_person column). */
  | 'enslaved'
  /** Named as holding someone in slavery: enslaver, owner, claimant. */
  | 'enslaver'
  /** Bought people at a sale. */
  | 'buyer'
  /** A parent, spouse or other relative named on the record. */
  | 'relative'
  /** A member of the household (a tax list's dependents). */
  | 'household'
  /** Named for another reason (a guardian). */
  | 'associate';

/** A row of archive_people. Alternate spellings of one person share person_no. */
export interface IndexedPerson {
  collection_id: string;
  table_name: string;
  record_id: string;
  person_no: number;
  role: PersonRole;
  source_column: string;
  /** The name as written, tidied. */
  full_name: string;
  given: string | null;
  /** First given name: lowercase letters only. A single letter is an initial. */
  given_key: string | null;
  surname: string | null;
  surname_key: string | null;
  /** Soundex of the surname, for spelling variants. */
  surname_sx: string | null;
  state: string | null;
  county: string | null;
  /** The record's main place as written, normalised, for places that aren't a county. */
  locality: string | null;
  year: number | null;
}

export type MatchTier = 'strong' | 'likely' | 'possible';

export type MatchRelationship =
  /** The same person appears in both records. */
  | 'same_person'
  /** Both records name the same enslaver or buyer. */
  | 'same_enslaver'
  /** One record's enslaver or buyer is who the other record is about. */
  | 'enslaver_link'
  /** A relative, household member or associate is named in both. */
  | 'named_in_both'
  /** Different people sharing a surname and a place. */
  | 'family';

export interface RecordRef {
  table_name: string;
  record_id: string;
}

/** One side of a matched pair: the record, and the person in it that matched. */
export interface MatchSide extends RecordRef {
  collection_id: string;
  name: string;
  role: PersonRole;
  /** The record's year, when matching just read it from the index. */
  year?: number | null;
}

/** A scored link between the record being matched (`self`) and another record. */
export interface PairMatch {
  self: MatchSide;
  other: MatchSide;
  relationship: MatchRelationship;
  score: number;
  tier: MatchTier;
  reasons: string[];
}
