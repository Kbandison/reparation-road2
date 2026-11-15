-- Related Records: the people index and stored, reviewable matches.
--
-- Run once in the Supabase SQL editor. Safe to re-run. No existing data is
-- changed except the six hand-made links fixed in step 6.
--
-- Related Records used to search five collections by text each time a record
-- was opened, and found none of the links made by hand. This adds:
--   1. archive_people       one row per person named in any archive record
--   2. record_matches       scored links between two records, with a review status
--   3. record_match_runs    which records have had their matches worked out
--   4. record_match_flags   "Not the same person?" reports from members
--   5. archive_people_stats how much of each collection is indexed
-- Until this is run the site shows hand-made links only. After it is run, the
-- index is filled from Admin → Related Records → Index.

-- 1. The people index. The app writes it (imports, record edits, the admin
--    "Build index" button); nothing here reads the collection tables.
CREATE TABLE IF NOT EXISTS public.archive_people (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Deleting a collection removes its people.
  collection_id uuid NOT NULL REFERENCES public.collections(id) ON DELETE CASCADE,
  table_name text NOT NULL,
  record_id text NOT NULL,
  -- Which person in the record; alternate spellings of one person share it.
  person_no smallint NOT NULL,
  -- principal, enslaved, enslaver, buyer, relative, household, associate
  role text NOT NULL,
  source_column text NOT NULL,
  full_name text NOT NULL,
  given text,
  given_key text,
  surname text,
  surname_key text,
  surname_sx text,
  state text,
  county text,
  locality text,
  year smallint,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS archive_people_name_idx ON public.archive_people (surname_key, given_key);
CREATE INDEX IF NOT EXISTS archive_people_sound_idx ON public.archive_people (surname_sx, given_key);
CREATE INDEX IF NOT EXISTS archive_people_record_idx ON public.archive_people (table_name, record_id);
CREATE INDEX IF NOT EXISTS archive_people_collection_idx ON public.archive_people (collection_id);

-- 2. Matches. A pair is stored once, with the record that sorts first
--    (table name, then id) as "a".
CREATE TABLE IF NOT EXISTS public.record_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  a_table text NOT NULL,
  a_record_id text NOT NULL,
  a_collection_id uuid NOT NULL,
  -- The person in each record that matched, and how the record names them.
  a_name text NOT NULL,
  a_role text NOT NULL,
  b_table text NOT NULL,
  b_record_id text NOT NULL,
  b_collection_id uuid NOT NULL,
  b_name text NOT NULL,
  b_role text NOT NULL,
  -- same_person, same_enslaver, enslaver_link, named_in_both, family
  relationship text NOT NULL,
  score smallint NOT NULL,
  tier text NOT NULL CHECK (tier IN ('strong', 'likely', 'possible')),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- auto = found by the matcher; confirmed / rejected = decided by an admin.
  status text NOT NULL DEFAULT 'auto' CHECK (status IN ('auto', 'confirmed', 'rejected')),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  flag_count integer NOT NULL DEFAULT 0,
  rules_version smallint NOT NULL DEFAULT 1,
  -- Both records are in one table (the same person in a yearly list, say).
  -- The review queue leaves these out by default.
  same_table boolean GENERATED ALWAYS AS (a_table = b_table) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (a_table, a_record_id, b_table, b_record_id)
);

CREATE INDEX IF NOT EXISTS record_matches_a_idx ON public.record_matches (a_table, a_record_id);
CREATE INDEX IF NOT EXISTS record_matches_b_idx ON public.record_matches (b_table, b_record_id);
CREATE INDEX IF NOT EXISTS record_matches_review_idx ON public.record_matches (status, same_table, tier, score DESC);
CREATE INDEX IF NOT EXISTS record_matches_flagged_idx ON public.record_matches (flag_count DESC) WHERE flag_count > 0;
CREATE INDEX IF NOT EXISTS record_matches_a_collection_idx ON public.record_matches (a_collection_id);
CREATE INDEX IF NOT EXISTS record_matches_b_collection_idx ON public.record_matches (b_collection_id);

-- 3. Which records have been matched, and under which version of the rules.
CREATE TABLE IF NOT EXISTS public.record_match_runs (
  table_name text NOT NULL,
  record_id text NOT NULL,
  rules_version smallint NOT NULL,
  matched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (table_name, record_id)
);

-- 4. Member reports on a match. One per member per match.
CREATE TABLE IF NOT EXISTS public.record_match_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.record_matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, user_id)
);

-- Server-side only: the app reads and writes all four with its service role,
-- which bypasses row level security. No policies means no one else can.
ALTER TABLE public.archive_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.record_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.record_match_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.record_match_flags ENABLE ROW LEVEL SECURITY;

-- 5. How much of each collection is in the index, for the admin Index tab.
CREATE OR REPLACE FUNCTION public.archive_people_stats()
RETURNS TABLE (collection_id uuid, people bigint, records bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.collection_id, count(*) AS people, count(DISTINCT p.record_id) AS records
  FROM public.archive_people AS p
  GROUP BY p.collection_id;
$$;

REVOKE ALL ON FUNCTION public.archive_people_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.archive_people_stats() TO service_role;

-- 6. Six hand-made links still pointed at collection names from before the
--    reorganisation, so opening them gave "page not found". The app now finds
--    a link's collection from its table, so this can't recur; this corrects
--    the stored names too.
UPDATE public.related_records AS r
SET source_collection_slug = c.slug, source_collection = c.name
FROM public.collections AS c
WHERE c.table_name = r.source_table
  AND c.discriminator_column IS NULL
  AND r.source_collection_slug <> c.slug
  AND NOT EXISTS (SELECT 1 FROM public.collections AS x WHERE x.slug = r.source_collection_slug);

UPDATE public.related_records AS r
SET target_collection_slug = c.slug, target_collection = c.name
FROM public.collections AS c
WHERE c.table_name = r.target_table
  AND c.discriminator_column IS NULL
  AND r.target_collection_slug <> c.slug
  AND NOT EXISTS (SELECT 1 FROM public.collections AS x WHERE x.slug = r.target_collection_slug);

NOTIFY pgrst, 'reload schema';

-- Check (optional): should return 0 rows once step 6 has run.
-- SELECT source_collection_slug, target_collection_slug FROM public.related_records
-- WHERE source_collection_slug NOT IN (SELECT slug FROM public.collections)
--    OR target_collection_slug NOT IN (SELECT slug FROM public.collections);
