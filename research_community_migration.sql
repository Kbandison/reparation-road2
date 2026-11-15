-- Research activity: who else is researching a record, "also viewed"
-- suggestions, saved searches, and the assistant's memory of a research goal.
--
-- Run once in the Supabase SQL editor, after ai_features_migration.sql.
-- Safe to re-run. No existing data is changed.
--
-- Nothing here shows one member's activity to another until an admin turns
-- that on (Admin → AI Usage → Research activity), which records the date in
-- app_settings.research_sharing_start. Only activity from that date on is ever
-- shown, so nobody's earlier browsing is exposed after the fact.

-- 1. user_activity: how often and how long, not only "last seen".
ALTER TABLE public.user_activity
  ADD COLUMN IF NOT EXISTS views integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS seconds integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS first_at timestamptz NOT NULL DEFAULT now();

-- "Who else looked at this record / ran this search".
CREATE INDEX IF NOT EXISTS user_activity_target_idx
  ON public.user_activity (type, target_slug, collection_slug, occurred_at DESC);

-- 2. Each member's choice to be seen. On by default; the switch is in
--    Dashboard → Settings.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS research_sharing_enabled boolean NOT NULL DEFAULT true;

-- 3. Off for everyone until an admin sets a start date.
INSERT INTO public.app_settings (key, value, description)
VALUES (
  'research_sharing_start',
  'null'::jsonb,
  'When members began seeing who else researched a record or search. Null = off. Only activity from this moment on is shown.'
)
ON CONFLICT (key) DO NOTHING;

-- 4. Record one view, search or stretch of reading time. A repeat adds to the
--    same row. Runs as the signed-in user, so row level security still applies.
CREATE OR REPLACE FUNCTION public.track_activity(
  p_type text,
  p_target_slug text,
  p_target_name text DEFAULT NULL,
  p_collection_slug text DEFAULT NULL,
  p_parent_slug text DEFAULT NULL,
  -- Time spent since the last call. 0 means "a new view".
  p_seconds integer DEFAULT 0
)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  INSERT INTO public.user_activity AS a
    (user_id, type, target_slug, target_name, collection_slug, parent_slug, seconds)
  VALUES
    (auth.uid(), p_type, p_target_slug, p_target_name, p_collection_slug, p_parent_slug,
     least(greatest(p_seconds, 0), 3600))
  ON CONFLICT (user_id, type, target_slug) DO UPDATE SET
    occurred_at = now(),
    target_name = coalesce(excluded.target_name, a.target_name),
    collection_slug = coalesce(excluded.collection_slug, a.collection_slug),
    parent_slug = coalesce(excluded.parent_slug, a.parent_slug),
    views = a.views + CASE WHEN p_seconds > 0 THEN 0 ELSE 1 END,
    -- One request can add at most an hour, and a row at most a day.
    seconds = least(a.seconds + least(greatest(p_seconds, 0), 3600), 86400);
$$;

REVOKE ALL ON FUNCTION public.track_activity(text, text, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.track_activity(text, text, text, text, text, integer) TO authenticated;

-- 5. "Members who viewed this also viewed": other records opened by the people
--    who opened this one. Counts people, never names them, needs at least two,
--    and leaves out anyone who has switched sharing off.
CREATE OR REPLACE FUNCTION public.co_viewed_records(
  p_collection_slug text,
  p_target_slugs text[],
  p_since timestamptz,
  p_limit integer DEFAULT 6
)
RETURNS TABLE (collection_slug text, target_slug text, target_name text, viewers bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.collection_slug, o.target_slug, max(o.target_name) AS target_name, count(DISTINCT o.user_id) AS viewers
  FROM public.user_activity AS a
  JOIN public.profiles AS p ON p.id = a.user_id AND p.research_sharing_enabled
  JOIN public.user_activity AS o
    ON o.user_id = a.user_id
   AND o.type = 'record'
   AND o.occurred_at >= p_since
   AND o.collection_slug IS NOT NULL
   AND NOT (o.collection_slug = p_collection_slug AND o.target_slug = ANY (p_target_slugs))
  WHERE a.type = 'record'
    AND a.collection_slug = p_collection_slug
    AND a.target_slug = ANY (p_target_slugs)
    AND a.occurred_at >= p_since
  GROUP BY o.collection_slug, o.target_slug
  HAVING count(DISTINCT o.user_id) >= 2
  ORDER BY viewers DESC, max(o.occurred_at) DESC
  LIMIT least(greatest(p_limit, 1), 20);
$$;

REVOKE ALL ON FUNCTION public.co_viewed_records(text, text[], timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.co_viewed_records(text, text[], timestamptz, integer) TO service_role;

-- 6. What the assistant remembers about someone's research between
--    conversations. One note per person; they can read, change and delete it.
CREATE TABLE IF NOT EXISTS public.assistant_memory (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  research_goal text NOT NULL CHECK (char_length(research_goal) <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.assistant_memory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "assistant_memory_own" ON public.assistant_memory;
CREATE POLICY "assistant_memory_own"
  ON public.assistant_memory FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

NOTIFY pgrst, 'reload schema';
