# Project Updates

Newest first. Each entry records when it happened (UTC), what changed, and what comes next.

## 2026-12-06T19:45Z: `ai-features` is live

Kevin said to make everything live. `main` was fast-forwarded to `ai-features` (848260a) and the production deploy succeeded. Nothing on `main` was newer, so there was nothing to reconcile.

**What went live**
- Everything built on `ai-features` since October: the research assistant (now a magnifying-glass character on every page, with tips, sources and a visitor mode), scan transcription, import suggestions, the AI Usage page, research activity between members, and "Search elsewhere" links.
- All the SQL these need was already run. Research activity between members stays hidden until its switch is turned on in Admin → AI Usage.

**Checked on the live site**
- Home, a collection page and the assistant's usage endpoint answer; the character and its greeting appear.
- A scripted browser asking a visitor question was turned away by BotID, which is what BotID is for. A visitor question from a real browser, and a signed-in question, were not checked.

**Next actions**
- Kevin: ask one question signed out and one signed in on the live site.
- Set a $500 limit in the Anthropic Console if it isn't set.
- Client: publish the privacy wording before the research-activity switch is turned on; consider a line saying questions to the assistant are processed by Anthropic.

## 2026-12-06T21:30Z: Sources under every assistant answer (branch `ai-features`)

Kevin asked whether "Explain this record" pulls from the internet, and for a references bar like a search engine's. It usually doesn't: an explanation is the record plus the model's own background knowledge, with a web search only now and then.

**Minor updates**
- **Sources bar** under every answer: numbered chips, and the full list on a click. A source is a record or collection the assistant read in full, or anything the answer links. The list is worked out from what the tools returned and what the answer linked (`lib/assistant/sources.ts`), never from the model's say-so.
- **Numbered markers** beside each link in the answer, matching the bar.
- **Search the internet** is a globe switch beside the send button, for signed-in people (Kevin moved it from under the sources bar, then made it a switch). Pressing it only lights it; while lit, each question sent also searches the internet, and it stays lit until pressed again. Each such question uses up to three 1¢ searches. Outside pages are labelled "outside the archive, not verified".
- **Progress line:** something is always moving while an answer is on its way ("Thinking…", "Searching the archive, then the internet…", "Reading what it found…", "Writing…"). Before, the line vanished the moment the answer started and the chat sat silent. A web search now shows its card while it runs instead of after the answer.
- The pop-up chat is bigger on wide screens: 520 by 760 (it began at 380 by 560).
- The bar says plainly that general historical background comes from the assistant and has no source.
- Web answers sometimes come back with HTML links; they're converted so they render and count as sources.

**Not done**
- The web path (the internet button, outside sources in the bar) was checked against the live API from a script and by unit-checking the numbering, not clicked through signed in.
- The API's built-in web citations came back empty in testing, so outside sources rely on the links the assistant writes. The code picks the built-in ones up if they appear.

**Next actions**
- Kevin: try Explain this record, then the internet button, signed in on the preview.

## 2026-12-06T18:40Z: The assistant gets a character, tips, and a visitor mode (branch `ai-features`)

Kevin asked for the AI to be a pop-up helper in the spirit of the old office assistants. The chat bubble became a character; not on the live site.

**Minor updates**
- **Character:** a plain magnifying glass, drawn in code (`components/assistant/assistant-character.tsx`). No face: Kevin had the eyes and smile removed after seeing the preview. It floats, and the glint on its lens circles while an answer is being written. Motion stops for reduced-motion settings.
- **Tips:** written, not generated, so they cost nothing (`lib/assistant/tips.ts`). Three of them: a record is opened, a search finds nothing, a collection page is opened. Each kind shows once per browser session, goes away after 15 seconds, and "Don't show tips" turns them off for good. Pressing a tip's button opens the chat and asks its question.
- **Explain this record** (the button on a record) now opens the pop-up over the record and asks straight away, instead of going to the assistant page with the question typed in. Kevin's call after trying the preview. It works even if the character is hidden.
- **Greeting:** four seconds after the site is opened the character introduces itself and says what to ask it, once per browser session. Its button opens the chat without asking anything, so it never spends a question. Wording is in `welcomeTip` (`lib/assistant/tips.ts`), one version for visitors and one for signed-in people.
- **Move and hide:** the character can be dragged anywhere and stays there; the chat opens beside it. It can be hidden entirely, and "Show research assistant" appears in the footer and the dashboard sidebar to bring it back.
- **Phones:** no speech bubbles. A dot on the character means a tip is waiting, and it shows as a one-tap suggestion inside the full-screen chat.
- **Visitors (not signed in)** can now ask real questions, on Kevin's decision: 3 a day per visitor, 300 a day for all visitors together, both editable in Admin → AI Usage (0 per visitor = sign-in only). They get record titles and links only, never fields, matched text or transcriptions; members-only matches are a count and a link to the collection. No record detail, related records, web search or saved history. Every answer carries a line about a free account or membership.
- Visitor questions pass Vercel BotID, are counted by IP address through the existing rate limiter, and stop at the same pause point as everyone else's. **No new SQL.**
- The chat code now downloads only when someone opens it, since the character is on every page.
- Members-only rows in search results inside the chat link to Membership.

**Not done**
- Visitor spend shows inside "Research assistant" on the AI Usage page, not on its own line (that needs a database change).
- Signed-in behavior was type-checked and built but not clicked through with a real login in this session. The visitor path, tips, drag, hide and phone layout were tested in a browser.

**Next actions**
- Kevin: look at it on the preview, signed in and signed out.
- Decide whether the character needs real illustrated art, and a name.
- Merge to main when approved (separate decision).

## 2026-11-15T20:04Z: Research activity between members, outside searches, and a fuller assistant (branch `ai-features`)

The client asked for the site to use what people look at to suggest records, to show when other users are researching the same thing, and for the AI to act as a research assistant. Built on `ai-features`; not on the live site.

**Minor updates**
- Tracking now covers searches and time spent on a record, as well as opens. Hovers were left out on purpose: they're noise, and phones have none.
- **Others researching this** on the record pop-up, search results and record threads in the forum: members' forum names, threads about the record, a "Start a discussion" button that opens the post form with the record attached, and "Members who viewed this also viewed". Members only.
- Kevin chose names shown by default with no opt-in step. Two guard rails he approved: an off switch per member in Settings, and a site-wide switch (Admin → AI Usage) that is off until turned on and never shows activity from before that moment.
- **Search elsewhere** on each record: Google, Google Books, FamilySearch, National Archives, Chronicling America, Internet Archive, filled in with the person's name, place and years.
- **Assistant:** reads the member's family tree, remembers a research goal between conversations, has an "Explain this record" button, and can search the web (labelled unverified; 1¢ a search, in the AI budget). Tested with one live question: it read the tree and ran a real web search.
- Its related-records lookup now uses the same loader as the Related Records panel, so it sees the matcher's results as well as hand-made links.
- The match review queue shows when members opened both records of a pair.
- Privacy wording drafted in `PRIVACY_DRAFT_research_activity.md` for the client.

**Not done**
- No private messages: "connect" means the other member's forum profile and a thread.
- A Freedmen's Bureau search link was left out because its search address couldn't be confirmed; FamilySearch covers those records.
- Member activity is shown to reviewers as evidence for a match; it doesn't change a match's score.

**Next actions**
- Kevin: run `research_community_migration.sql`.
- Client: approve the privacy wording; decide whether to email members first.
- Then publish the wording and turn the switch on the same day.
- Later: a research log in the assistant; private messages if the client wants them.

## 2026-11-15T18:37Z: Related Records rebuilt on a people index

Tested against the eight links made by hand, checked from both records, the old matcher found 0 of 16. It searched 5 of the 52 collections, picked by category tags, and counted one shared word as a match ("Ceaser (Negro)" matched "Mary (a free negro)"). The new matcher finds 16 of 16, and the family tree's suggestions, which had the same gap, now find both records for all 7 of those people (was 0 of 7).

**Minor updates**
- New people index (`lib/people-index/`, table `archive_people`): every person a record names, with role, split name, sound-alike code, place and year. Built from column names, so new imports are covered. On the live data it reads about 240,000 people from 125,000 records.
- Matching (`match.ts`, `score.ts`) looks people up by name across every collection and scores on the name, how rare it is, place, years, and a second person named in both records. Tiers: Strong and Likely are public, Possible is admin-only.
- Matches are stored (`record_matches`), worked out the first time a record is opened. Each shows its reasons, e.g. "Same name · Uncommon surname · Same state (Maine)".
- **Admin → Related Records** now has three tabs: **Review matches** (side-by-side Confirm / Not a match, with a filter for member reports), **Hand-made links** (the existing tool), and **Index** (build or rebuild, fill the queue per collection, and a check of the matcher against hand-made links).
- Signed-in visitors get a "Not a match?" link on each match (`/api/related-records/flag`, rate-limited).
- The record page shows matches too; it used to show hand-made links only.
- Fixed: six hand-made links opened "page not found" because they stored collection names from before the reorganisation. A link's collection is now read from its table, so a rename can't break one again.
- Fixed: the Related Records endpoint named records in members-only collections to anyone. Those now show as a locked card with the collection name only.
- Fixed: the endpoint read any table named in the request. The table now comes from the collection.
- Imports (on publish) and record edits and deletes update the index. Removed the old matcher's unused code from `lib/collections/matching.ts`; the family tree keeps its text search only until the index is built.

**Next actions**
- Kevin: run `related_records_people_index.sql`, then build the index (Admin → Related Records → Index, or from the terminal).
- After that: confirm matches save and reload as expected on the live tables, then run "Find matches" on the smaller collections to fill the review queue.
- Later: an AI second pass over the Possible tier, labelled as AI. Remove the family tree's text-search fallback once the index is live.
- `app_settings.related_records_config` isn't read by anything on `main` and can be deleted.

## 2026-11-08T20:44Z: Lighter blur, and a notice before leaving for the source

The client asked for the blur to be "almost legible, but not", enough to make people click through, and for a notice before the link takes them away.

**Minor updates**
- Blur level E (`lib/images/blur-scan.ts`): shrink to 520px instead of 200, with a lighter softening. Rows, ruling and the shape of the handwriting show; no word is readable at 3x zoom. Picked from five levels rendered on the Bonham page. The step beyond E (700px) looked almost the same, so E is about as close to legible as this method goes while staying safe.
- **Re-blur at the current strength** (Edit → Blurred images; `reblur-prepare` in `/api/admin/image-blur`, `reblurCollection` in `lib/images/run-blur.ts`): re-makes every copy from the originals in private storage and overwrites it in place. Links don't change and the originals stay private. Copies now upload with a 5-minute cache (was an hour), so changes reach visitors quickly.
- Source links (the hover overlay and the "View original" links) open `LeavingSiteDialog`: "You're leaving Reparation Road", the destination site, a 5-second countdown ring, **Go now** (a real link, so it opens a new tab) and **Stay here**. Kevin chose new tab, button only: browsers block tabs opened by a timer, so at zero it says "Click Go now to open it" and highlights the button.
- Checked: the shipped code's blur is byte-identical to the approved sample E (Bonham PDF, 38 KB, 0.4s). The dialog was tested in a production build on a temporary page (since deleted): countdown 5→0, nothing opened at zero, Go now opened the Georgetown link in a new tab, Escape and Stay here close it, reopening restarts at 5, no page errors, desktop and phone layouts. `tsc` and ESLint are clean.
- Also confirmed live: Bonham's first blur (by the client, 20:29Z) worked end to end. All 82 records point at the copy, and the original's public URL returns 400.

**Next actions**
- After deploy: Bonham → Edit → Blurred images → **Re-blur at the current strength**. Visitors see level E within 5 minutes; the old copy was cached for up to an hour.

## 2026-11-08T20:17Z: Leftover tables stop blocking imports; Unused tables page

The client deleted Samuel Bonham & Co. to practice the import with a source link and the blur. Deleting a collection keeps its table unless "Also delete the data table" is ticked, so `samuel_bonham_co` (82 records) stayed. Re-importing under the same name then stopped at "A table named samuel_bonham_co already holds 82 records".

**Minor updates**
- Import wizard: a table that holds records but belongs to no collection gets its own notice with **Replace the leftover table**. You type the table name to confirm, it's removed, and the import creates a fresh table. A table another collection uses still blocks as before.
- Delete window: when the table is kept, it now says the table stays, shows under Unused tables, and blocks re-importing under the same name until removed. The bulk delete says the same.
- **Admin → Collections → Unused tables**: every records table no collection uses (38 on 2026-11-08, 7,368 records: 24 left over, 11 legacy copies, 3 backups), newest first. Each shows its row count, newest record, related-record and citation links, a peek at three rows, and Remove behind a typed confirmation.
- Safety (`lib/collections/unused-tables.ts`): only tables shaped like a collection's records table (id, slug, image_path or ocr_text), never the site's own tables, and never one any collection uses, re-checked at the moment of removal. No CASCADE, so anything depending on the table makes the removal fail with the reason. Related-record links and citation overrides pointing at it are cleared.
- Checked against the live database, read-only: all 34 tables that collections use are refused; site tables, a view and bad names are refused; `samuel_bonham_co` and the hyphenated `slave-importation-ga` are allowed. `tsc` clean and the production build passes.

**Next actions**
- The client can re-import Samuel Bonham & Co.: on Preview, Replace the leftover table, then tick Blur the images and set the link.
- Review the 37 older unused tables and remove the ones nobody needs.

## 2026-11-08T19:47Z: Blurred images for rights-restricted collections

Some scans can't be shown in full because of rights, licensing, or the terms agreed with a document's owner. Samuel Bonham & Co. is the first. A collection can now show everyone a heavily blurred copy of each scan, with the image linking to the original at its source. The blur is real: the copy is a different, low-detail file, and the original moves to private storage, so it can't be fetched from the page.

**Minor updates**
- `image_blur_migration.sql` (manual run): `collections.blur_images`, `image_link`, `image_link_column`; the `blurred_scans` table (admin-only, RLS on with no policies); the `blurred-images` (public) and `restricted-images` (private) buckets.
- Blurring runs in the admin's browser (`lib/images/blur-scan.ts`, driven by `lib/images/run-blur.ts`). Each image is shrunk to 200px on its long side, softened and scaled back up. Kevin picked this strength over a heavier 96px version, because the lighter one still reads as a page. PDFs are rendered with PDF.js and rebuilt as blurred PDFs with pdf-lib, so the PDF viewer and "Open in new tab" still work. New dependencies: `pdfjs-dist` 6.5.438 (Mozilla, Apache-2.0) and `pdf-lib` 1.17.1 (MIT). `scripts/copy-pdfjs-assets.mjs` copies PDF.js's worker and decoders into `public/pdfjs/` (git-ignored) on `predev` and `prebuild`.
- `/api/admin/image-blur` hands out signed URLs, then relinks every reference to the blurred copy (record scans in any collection, `image_url` on older tables, cover images) and moves the original to the private bucket. Restore reverses it. Work runs in batches of 5, so no request runs long.
- Admin → Collections → Edit → **Blurred images**: blur, blur waiting images, restore originals, a link for every record, and the per-record link column. The window can't close mid-run.
- Visitors: with a link, hovering the image shows "View the original image at <site>" and the whole image opens it in a new tab (always visible on touch screens). With no link, the image keeps its zoom and a PDF keeps "Open in new tab". A scan not blurred yet shows "Image being prepared" in the modal, the record page, book covers, family-tree cards, full-screen paging and the admin record editor.
- Import wizard: new collections can be set to blur (Collection step) and given a link column (Preview step). Blurring runs as its own progress phase before the collection publishes. Imports into a blurred collection blur their new scans.
- New import mode **Add a column to existing records** (`lib/import/add-column.ts`, `/api/admin/record-columns`). It matches spreadsheet rows to records on one to three columns, reports unmatched, ambiguous, conflicting and blank rows before writing, writes text values by record id (only the collection's own rows), and can set the column as the collection's image link column.
- The Upload Images page shows both blur buckets read-only. The import's image step doesn't offer them.
- Checked: `tsc` clean and the production build passes. The Bonham PDF blurred in 0.3s headless (7 KB, same page size), and inside a temporary page in a real production build (PDF 0.5s, a 476 KB JPEG scan 0.9s, worker and WebAssembly loaded from `/pdfjs/`). The temporary page was then deleted. Logic checks cover bucket detection, pending vs blurred, link precedence, URL safety (`javascript:` refused) and the matching planner.

**Next actions**
- `image_blur_migration.sql` run and checked 2026-11-08 (columns, table hidden from the public, bucket visibility); deployed the same day.
- Blur Samuel Bonham & Co. from Edit and set its link. Then check the record modal, record page and full-screen paging live, and confirm the original PDF's public URL no longer serves.
- Not yet exercised against live storage: the relink/move/restore route. Bonham is its first real run; Restore undoes it.

## 2026-11-08T18:44Z: Collection-level citations and sources work

The collection-level Citation & Source editor never saved anything. The August migration added `collections.source_information`, but `citation_template` was never created. The editor sent both in one update, PostgREST rejected the whole thing over the missing column, and the editor ignored the error and showed "Saved". No collection had a source. On 2026-11-07 someone entered collection-wide sources (a DAR book, a NARA special list) as overrides on one record each in African American Revolutionary Soldiers and Free Black Heads of Household 1790. Those two overrides are left as they are for now.

**Minor updates**
- `collection_citation_template.sql` adds the missing column (manual run).
- The editor moved into Admin → Collections → Edit (`components/admin/collection-citation-fields.tsx`), so folders can have one too: citation format with placeholder chips that insert at the cursor, a live preview, a status badge (Custom / From *folder* / Default), and the source with what a blank field inherits. The two fields are sent only when changed, and save errors now surface through the modal's toast. The old panel above the admin records table is gone.
- Folder fallback: record override → tab → parent folder(s), each field on its own (`lib/collections/citation.ts`). The record edit window's hint shows the inherited source.
- URLs in sources are now links in "Cite this Record".
- Fixed in "Cite this Record": paging the record modal from a record with an override to one without kept showing the first record's override.
- Checked: `tsc` clean and the production build passes; resolver checks (independent fallback, two-level folders, cycle guard, partial rows, default citation identical to before); collection, tab and folder pages render 200 on a local production build against the live database.

**Next actions**
- SQL run and deployed 2026-11-08; collection, tab and folder pages checked live (200).
- Removed the same day: a Source card on the collection page, shipped with this change. The source now shows only under "Cite this Record" on each record.
- Set a source on a collection from Edit and confirm "Cite this Record" shows it, on a tab and on a folder's tab.
- Decide later whether to move the two record-level sources up to their collections.

## 2026-10-25T20:11Z: AI features on the `ai-features` branch (not live)

Built on a branch off main, kept off main until Kevin says so: page transcription, import column suggestions, the research assistant moved from `future-checklist` with caps per account level, and an admin view of AI spend against a $500 monthly budget. `ai_features_migration.sql` was run and checked on the live database the same day.

**Minor updates**
- **Usage, caps and budget** (`lib/ai/`): every Claude call is logged with tokens and cost (`ai_usage`; prices in `lib/ai/models.ts`). Assistant caps: free 10/day and 50/month, members and donors 40 and 400, admins none. The assistant pauses for non-admins at $450 of monthly spend, and admin tools stop at $500. A question reserves its slot atomically (`ai_reserve_assistant_message`, per-user advisory lock). A question that fails before answering doesn't count against the user, but its spend counts toward the budget. Admin → AI Usage shows spend by feature and by user, and edits the caps (`app_settings.ai_limits`). The cap functions are service-key only; anon calls were checked and refused.
- **Assistant** (`lib/assistant/`, `/api/assistant/*`): moved to the official Anthropic SDK (1.3.0) and Claude Sonnet 5; the AI SDK v6 the branch used is a major version behind. Answers stream as JSON lines; a small hook (`lib/hooks/use-assistant-chat.ts`) replaces `useChat`. Tools call the search engine directly with the user's real access (the old tool fetched the search endpoint without the user's cookies). Members-only matches come back as counts only, and related records in locked collections hide their names. Fixed tools: the bookmarks tool read columns that don't exist, collection filters broke on commas and parentheses, `find_records` was retired, and `record_id` is validated as a uuid. Each answer stores its exact API turns, and history replays them; a turn that stops mid-tool is closed with "interrupted" results. Mounted in `MainNavServer` (it already looks up the user), plus an Assistant nav link.
- **Transcription** (`lib/transcription/`, Admin → Transcriptions): pages go to Claude through Supabase's resize endpoint at 2576px (a 29 MB original arrives as 0.87 MB). There is one transcript per page (`scan_transcriptions`, keyed `bucket/path` via `referenceKey`), shown under the scan in the record viewer with an AI label. Admins correct transcripts in place; Claude's original is kept in `ai_text`. The pilot runs the same pages through Sonnet 5 and Opus 5.5 (`transcription_trials`). Batches use the Batch API at half price. A batch is refused if it would pass the budget, and running batches hold their estimate against it. Collection is idempotent: only one caller can switch a job to ingesting, transcripts never overwrite existing ones, and the cost is logged under the job's id. Pages with OCR text are skipped unless "Also redo" is ticked. Each batch can pick its own model.
- **Search finds transcripts:** `lib/collections/search.ts` now holds the search engine (moved out of the route; on 5 queries it returned the same groups, totals and record ids as live). It adds "On scanned pages" hits, one per page with a snippet, only for collections the viewer can open.
- **Import suggestions** (`lib/ai/mapping.ts`): when a file is read, Claude checks column matches in the background. Differences show under each column with Accept and Apply all. New collections get suggested table and search columns on Preview (`components/admin/import-display-columns.tsx`). The prompt keeps notes and transcriber's-notes columns, and picks names and places for search.
- **Live tests** (about $4.20, all logged, including two Opus reruns of the runaway page): a pilot of 20 pages × 2 models, a batch of Manumission Books, 4 assistant questions, and 2 import-suggestion calls.
  - **Pilot cost per page in a batch:** Sonnet 2.4¢ (20/20 read); Opus 4.5¢ (19/20).
  - **Pilot agreement between models:** 98–100% on the pension letters, 82–98% on the Georgia and SC registers, 52–87% on the St. Augustine baptisms (Sonnet marked words illegible that Opus read), and 74–85% on the Cherokee Henderson Roll.
  - **Pilot failure, fixed:** Opus ran 16,000 and then 32,000 tokens on one Cherokee page without finishing, where Sonnet needed 8,400. A rerun showed every token went to reasoning, none to text; the "read once" prompt line didn't change that. At effort medium, Opus finished the page in 50s for 15¢ (6,309 tokens) and read all ~40 column headings of the 1835 roll. Sonnet had paraphrased them as "[illegible column headers…]", which breaks the word-for-word rule. Transcription now runs Opus at medium and Sonnet at high (`effortFor` in `lib/transcription/prompt.ts`); the limit stays at 16,000.
  - **Batch:** all 26 pages done in about 3 minutes for $0.33 (estimate $0.52). Collecting the results a second time didn't double-count. Search found "Plantation" on a page through its transcript; logged out, the collection stayed locked.
  - **Assistant:** 0.2–1.1¢ per question with prompt caching. As a free account, 7 members-only groups came back with no record data.
- **SQL tests:** 14 PGlite tests of the migration, run with Supabase's default grants.
- **Previews build without email or payment keys:** the Resend and Stripe clients were created when their modules loaded, and both constructors throw without a key. A Vercel preview (no `RESEND_API_KEY`) therefore failed the whole build at `/auth/callback`. Both are now created on first use (`lib/resend.ts` `getResend`, `lib/stripe/client.ts` `getStripe`); with the keys set, production behaves exactly as before. Reproduced locally by building with `.env` files skipped (`__NEXT_PROCESSED_ENV=true`). A preview still needs the three Supabase variables: the sitemap reads the archive at build time. It also needs `ANTHROPIC_API_KEY` for the AI features.

**Next actions**
- Kevin and the client compare the pilot readings in Admin → Transcriptions, then choose the batch model, per collection where it matters.
- Set a $500 monthly spend limit in the Anthropic Console as a hard backstop.
- When ready to go live: merge to main and deploy.

## 2026-10-25T19:05Z: Search stops giving away members-only records

Site search read every table with the service key and returned matching records from every collection, whatever the visitor's membership. Searching "john" while logged out returned 47 result groups; 43 were from members-only collections and showed names, ages, places and dates. `/api/collection-search/record` went further and returned any members-only record in full to anyone who had its id or slug. Slugs are guessable (`john-smith-0`), and search handed out the ids.

**Minor updates**
- `lib/collections/access.ts`: `getViewerAccess` reads the viewer once, and `accessFor` applies the paywall rule (free collections are open; every other tier needs a paid or donor membership). `checkCollectionAccess` now uses both, with unchanged results.
- Search keeps showing members-only matches as a locked teaser: open results first, then one card ("18,929 more matching records in 43 members-only collections") with a Sign in or View membership button and an expandable list of the collections and their match counts (`components/collection/locked-search-summary.tsx`, on both the collection browser and `/search`). No record data is sent; paging a locked collection returns nothing.
- The record endpoint answers 403 for a members-only record the viewer can't open, and the page-scan list endpoint (`/images`) does the same. Clicking a bookmark from a members-only collection, saved while a member, now says so instead of doing nothing.
- Checked on a local production build against the live database, logged out: 43 of 47 groups locked with zero records, the 4 free collections unchanged, members-only record and scan list refused, free ones served. The access rule was tested for anonymous, free, paid and donor viewers against the collection pages' check. Screenshots at desktop and phone width.

**Next actions**
- Deployed 2026-10-25 and checked live (logged out): 43 of 47 groups locked with no record data; members-only record refused with 403.
- Fixed the same day: the forum's "Attach an archive record" picker treated each search result group as a single record, so it listed collections with blank titles and attached nothing usable. It now lists the records themselves (`components/forum/record-picker.tsx`): real titles, up to 5 per collection so one large collection can't fill the list, and nothing from members-only collections the user can't open (it says how many matches those hold). Checked against live search results for "john" and "smith": 20 and 16 records with names, none blank.

## 2026-10-25T18:10Z: Imports of any size

A large table failed with "The file failed its final check". Vercel refuses any request or response over 4.5 MB (FUNCTION_PAYLOAD_TOO_LARGE). The wizard uploaded the file and got every row back in one response, then sent every row, plus every image match, in a single request, twice (once for the check, once for the insert). At about 263 bytes per row, anything past roughly 17,000 rows failed before a single row was written. The message was vague because Vercel's refusal is plain text and the wizard only read JSON.

**Minor updates**
- The spreadsheet is read in the browser, in a Web Worker so the page stays responsive (`lib/import/read-spreadsheet.ts`, `parse-spreadsheet.ts`, `parse-spreadsheet.worker.ts`). It uses the same SheetJS reading as before, with the same rows and row numbers. The server no longer parses files, and the route no longer imports `xlsx`.
- Rows go to the server in chunks of up to 5,000 rows or 3 MB (`lib/import/chunks.ts`). A realistic 40,000-row file is 14.4 MB in one piece; chunked, its biggest request is 1.8 MB. Each chunk carries only its own rows' image matches (`imageMappingForRows`).
- Every chunk is dry-run before any is written. Existing collections get this check too, so a value that doesn't fit still means nothing goes in.
- Inserting shows a progress bar ("Saving records… 12,000 of 34,512"), and the browser asks before the tab is closed mid-import.
- When a chunk's request fails in a way that could have happened midway (5xx or a dropped connection), the wizard reads the table's row count (`GET ?action=row-count`). A chunk that fully landed is counted, one where nothing landed is retried once, and anything else stops the import. The rows that didn't go in, or may not have, land in "Download rows to fix" with the reason. There are no blind retries, so rows can't be saved twice.
- Slugs keep their `<name>-<row index>` numbering across chunks (`assignUniqueSlugs` takes an offset; the route takes `slugOffset`). A test confirms chunked slugs match whole-file slugs.
- Errors that aren't the API's own JSON now read plainly, e.g. "The request was too large for the server (FUNCTION_PAYLOAD_TOO_LARGE)." (`lib/import/http.ts`).
- The import route sets `maxDuration = 300` explicitly.
- Checked: 29 helper tests (parsing matches the old server parse, chunk sizes, the retry and stop cases, slugs, error text); a production build read a 40,000-row file through the worker in Chromium in about 0.3s with the page still painting; the row count works on every table, including `enslaved_catholic_kentuky`; `tsc` and ESLint are clean on the changed files.

**Next actions**
- Re-run the import that failed. It most likely left the empty `18th_century_tax_lists` table (no collection uses it), which a retry under the same slug reuses automatically. Its `date` column was created as a whole number, so if the file's dates aren't all whole numbers, Preview will offer to convert it to text.

## 2026-10-11T19:08Z: Archive matching goes easier on the live database

Re-running archive matching for every tree person, four people at a time, slowed the whole site. Typical page queries went from about 70ms to 174ms, with spikes near a second, and the family tree was slow to open. The tree's automatic "match everyone" loop, which runs after a GEDCOM import, has the same pattern. The re-run was stopped at 1,150 of 2,846 people (all saved).

**Minor updates**
- Each person's ~30 collection searches now run four at a time instead of all at once (`lib/async.ts` `mapWithConcurrency`, used in `findArchiveMatches`). `matchBatch` matches two people at a time instead of four. During a 12-person "match everyone" batch, a typical page query measured 72ms (50ms idle), and the batch took about 11s of its 60s limit.
- `match_name_variants` now splits each table's names into words once per search and compares each distinct word once, instead of once per record. On a local copy of 18 archive tables: identical results on 1,200 real searches, 1.6x faster. Most of the remaining cost is reading and splitting every name on each search. Only a stored word index would remove that.

**Next actions**
- Run the updated `family_tree_name_variants.sql`.
- Finish the re-run for the remaining 1,696 people, one at a time, pausing automatically whenever page queries slow past ~250ms.
- Decide whether to build a stored name-word index (much faster variant search; needs upkeep whenever records change).

## 2026-10-11T18:32Z: Archive matching and Related Records stop failing silently

The exact record search behind family-tree suggestions and Related Records (`searchCandidateCollection` in `lib/collections/matching.ts`) had been erroring for most searches. It swallows errors and returns "no matches", so nothing looked wrong.

**Minor updates**
- 68% of tree people (1,940 of 2,846) got no exact suggestions at all. A comma or parenthesis in a birth or death place ("Warren County, Georgia") broke PostgREST's `or()` filter for every collection. The same happened in Related Records for any record whose place had a comma. Filter values are now double-quoted.
- Some collections could never be searched. Slave Compensation Claims, Liberation Census Rolls, Emigrants to Liberia and Slave Voyages have no `slug` column. Cherokee Henderson, Cherokee Reservation Claims and Seminole Captured Negroes have number columns that a text pattern can't run on. Enslaved Persons — Alabama has column names with spaces ("Entry Type"), which the request dropped. The search now reads each table's real columns and types (`getColumnTypes` in `lib/import/table-schema.ts`, the same schema read imports use, shared for five minutes). It filters only text columns, asks for `slug` only where it exists, and skips tables with no `id`.
- Checked live: 0 failed requests (was 279 for 12 people), and 10 of those 12 people now get suggestions (was 2). Related Records for records with comma places went from 0 to 1–5 results. Records that already worked are unchanged, at about 200–270ms.
- Alabama's collection settings were correct; only the search's request was wrong.
- `enslaved_catholic_kentucky_id.sql` gives Enslaved Catholic Baptisms — Kentucky the `id` every other collection table has (uuid primary key) and sets its record count. Its 4,006 rows were there all along. Without an id, its records couldn't be opened, bookmarked or matched, and Sync Record Counts read 0. Its table is hidden from logged-out visitors like most scholar-tier tables, which is the paywall working as intended.

**Next actions**
- Run `enslaved_catholic_kentucky_id.sql`, then re-run archive matching for everyone in every tree, so suggestions include exact matches, spelling variants and the Kentucky baptisms.

## 2026-10-11T18:09Z: Names spelled differently, and the picker fix

Name matching now allows for the way old records spell people: Pinkard and Pinckard, Elijah and Eilja, Wm for William, Polly for Mary. This covers the family-tree search, the "Save to family tree" picker, and archive suggestions. Exact matches still come first, and variant matches are labeled "Similar spelling" or "Nickname".

**Minor updates**
- Three kinds of variant (`lib/names/`), tuned against real archive rows so different names that look alike stay apart:
  - Same Soundex code, spelled within a letter or two, about the same length.
  - One letter added, dropped or swapped with its neighbour, same first letter, five letters or more. A letter replaced by a different one usually makes another real name (Waller/Walker, Clara/Clark), so that doesn't count.
  - About 85 groups of period nicknames and clerks' abbreviations (Jno, Thos, Wm, Chas, Patsy, Sukey…).
- Tree search and picker results show the label chip (`components/family-tree/name-variant-badge.tsx`). The picker dialog no longer widens off-screen on a phone when a name is very long.
- Archive suggestions: `lib/family-tree/variant-matching.ts` runs beside the exact search (`lib/collections/matching.ts`, also used by Related Records, unchanged), and each collection keeps its best three across both. The Postgres function `match_name_variants` (`family_tree_name_variants.sql`) finds candidates, and the app judges them with the same rules as the tree search. Until the SQL is run, suggestions stay exact-only.
- Variant matches stay inside one person's name. Fields listing several people are split at commas, `&`, "and" and parentheses ("Tom, Kate & Nan"), while "Bowers, John" stays whole. Separate first/last name columns are joined back into one name. Only name columns are compared, not places, ships, dates or OCR text.
- A person with a first name and a surname needs the surname plus a first name. Nicknames only count for first names, and only alongside another name word.
- Variant hits score 2 per name word against exact's 3, so an exact record always outranks its variant twin.
- Rehearsed on 158 real tree people against a local copy of 18 archive tables. 30 people gained suggestions, 145 in total. 39 were spelling variants (Ann McIntosh → Anna MacIntosh, John Radford → John Redford, William Ford → William Foard). The other 106 were exact full-name matches the old search was missing, mostly because it was failing outright (see the next entry).
- Also in this push: `43ac9ca` makes the "Save to family tree" picker open above the record viewer instead of behind it, and stops arrow keys in its search box from paging records.

**Next actions**
- Run `family_tree_name_variants.sql` in the Supabase SQL editor, then re-run archive matching for everyone in every tree.
- Enslaved Catholic Baptisms — Kentucky isn't empty: `enslaved_catholic_kentuky` has 4,006 rows but no `id` (or `slug`) column, so every query for it fails and the page shows nothing. Archive matching skips it for the same reason.

## 2026-10-11T17:09Z: Save archive records to people in your family tree

Any archive record can be saved to someone in your family tree, and a person can hold any number of records. Before, each person could have one linked record, chosen only from the auto-found suggestions.

**Minor updates**
- Record view: a "Save to family tree" button (family-tree users only) opens a picker. Choose the tree, find the person with the tree search (pre-filled with the record's name), and save. Records you've saved show "Saved to Amos Bird in My Family Tree" with links to the profiles, and can be removed from the picker.
- Profile: "Archive records" lists every saved record as a card with the scan, collection, a few key fields (read live from the archive), Open record and Remove. Possible matches now have Save, which adds to the list instead of replacing.
- Saved records are `tree_individual_matches` rows with status 'linked' (no database change). Removing one marks it dismissed so a re-scan won't suggest it again. The person's `archive_*` fields mirror the first saved record, which keeps the link badge on tree cards (`lib/family-tree/saved-records.ts`).
- New routes: `/api/family-tree/saved-records` (list for a record, save, remove) and `/api/family-tree/[treeId]/people` (a light list of people for the picker).
- The tree's person pop-up links to "Saved archive records" on the profile for your own trees.

**Next actions**
- Done the same day: the 1,399 suggestions pointing at the old per-county Register of Free Persons collections were deleted (none saved or dismissed), and archive matching was re-run for the 494 people they belonged to, with the app's own `matchAndPersist`. The result is 9,319 suggestions, none stale, 650 of them from the merged Register of Free Persons.

## 2026-10-11T16:50Z: Family tree search

A search box on the family tree finds anyone in the tree by name as you type, then takes the view to them.

**Minor updates**
- `components/family-tree/tree-search.tsx`: names in any order, partial words, accents and case ignored (`lib/family-tree/search.ts`). Results show life dates and birthplace. Arrow keys, Enter and Escape work, and "/" jumps into the box. Full width on phones. Works on read-only shared trees too.
- Pedigree view, whichever gets the person on screen: glide to them if they're drawn; open the line up to them if they're an ancestor past the shown generations (`ancestorPath` in `pedigree.ts`); otherwise center the chart on them for now, with "Back to [home person]". The saved home person only changes through the card's home button. Their ▾ relatives list opens when they have one.
- Free view: glide to their card, then open their details.
- The view glides over about half a second (instant with reduced motion). Dragging or zooming takes over, and the found card pulses, then keeps a gold ring until you click away.
- Checked against the three live trees: all 2,846 people land on screen (31 already drawn, 121 by expanding, 1,251 by re-centering in the 1,403-person tree). Each landing takes about 1ms to compute; a search under 5ms.

**Next actions**
- Try it on a phone and a laptop while logged in as an allowlisted admin (not checked in a browser here).

## 2026-10-04T21:48Z: Ex-Slave Pension shows its scans; hidden-collections audit

An audit for hidden collections found none: no drafts, orphans, tabs under unpublished or record-holding parents, or missing tables. It did find a collection with scans that never showed, a duplicate table, and a count bug.

**Minor updates**
- Ex-Slave Pension (127 letters) was marked "has images", but its table had no `image_path`, so no record showed its scan. `ex_slave_pension_scans_and_cleanup.sql` (run by hand) added the column and filled it from `ex_slave_pension_with_image` (same ids). All 127 resolve to files in `ex-slave-pension`.
- The same SQL dropped `sc_register_guardian`, an exact copy of Free Colored Register of Guardian (428 rows) left behind when the first import's placeholder tab was deleted.
- Sync Record Counts now totals nested folders from the bottom (`e02ed66`). Moving two registers into the new Diocese of St. Augustine folder had left Florida & Louisiana Records at 98 instead of 182 (corrected).

**Next actions**
- About 45 tables no collection uses are mostly pre-merge copies (`va_books_*`, `register_free_persons_*`, `slave_merchants_*`, `slave-importation-*`, `*_legacy`, `*_backup_*`), plus `ex_slave_pension_with_image`/`ex_slave_pension_images` (now redundant) and `archive_pages` (not read on main). Clean up later, checking each one's rows exist in the live table before dropping.
- Enslaved Catholic Baptisms — Kentucky is published but its table (`enslaved_catholic_kentuky`) is empty, so its page shows an empty list rather than "Coming Soon".

## 2026-10-04T21:17Z: Folders can be created and moved into; AI descriptions run on Claude

Folders (collections that hold other collections as tabs) could only be made in the database: Create New Collection needs a spreadsheet, and nothing let an admin move a collection into a folder. An empty folder also looked exactly like an empty tab, so the import offered it as a target. Separately, "Generate with AI" ran on Fireworks' Llama 3.3; it now uses Claude Sonnet like the site assistant.

**Minor updates**
- `collections_folders_migration.sql` (run once by hand) allows `display_type = 'folder'`, marks the 16 existing folders, and marks the 7 empty state collections (TN, KY, MD, AL, PA, NY, Civilian) as folders since they'll get tabs.
- Import Records has a third option, **Create Folder**: name, slug, parent folder, category, era, region, access tier and descriptions (the fields every existing folder uses). Folders go live at once and can sit inside folders. After creating one, "Create a collection inside it" starts a new collection there.
- Create New Collection's parent picker lists only folders (a collection with its own records hides any tabs under it) and has "+ New folder…" to make one without leaving the form.
- Admin → Collections → Edit has an **Inside folder** picker. A collection or folder can't move into itself or anything inside it, and folder record totals re-sync after a move. The API enforces the same rules (`lib/collections/folders.ts`).
- Empty folders are never offered as import targets.
- AI descriptions (`lib/ai/descriptions.ts`) use `claude-sonnet-5` through the official Anthropic SDK with schema-checked output, billed to `ANTHROPIC_API_KEY`. Folders get a folder-specific prompt that includes the names of the collections inside. Fireworks is no longer used.
- New dependencies: `@anthropic-ai/sdk`, `zod` (zod's range matches `future-checklist`).

**Next actions**
- Run `collections_folders_migration.sql` in the Supabase SQL editor. Until then, creating a folder shows a message asking for it.
- Make sure `ANTHROPIC_API_KEY` is set in the Vercel project's production environment before deploying; `FIREWORKS_API_KEY` can be removed afterwards.
- The site assistant on `future-checklist` is pinned to `claude-sonnet-4-6`; move it to `claude-sonnet-5` when that branch merges.
- `npm audit` shows 8 high findings in dev-only tooling (the `shadcn` CLI's `fast-glob`/`ts-morph`); production dependencies have none.

## 2026-10-04T20:56Z: Import links scans automatically; Register of Guardian repaired

The first import through the new flow, "Free Colored Register of Guardian" (428 records), saved bare filenames like `L20047_1845_no.2-53_001` instead of links to the scans already in `register-of-guardian-sc`. The wizard only matched images after a click on Auto-Match Images, and imported anyway without it. The Upload Images version showed the folder already added, which made the step look finished.

**Minor updates**
- Matching now runs by itself on the image step, and again whenever the names, folders or uploads change. The image column is preselected. Logic lives in `lib/import/image-matching.ts`.
- Only exact matches link automatically. Names are compared without file extension, case or punctuation, and only real extensions are dropped (scan names contain dots). Near misses (one name containing the other, e.g. a missing `…_001` next to `…_001b`) are listed for the admin to confirm instead of being guessed.
- The Preview step lists any image names still without a file and won't import until the admin confirms importing them without images.
- Link to existing records uses the same comparison. It used to cut names at the last dot, so it couldn't repair names like these.
- TIFF scans get thumbnails in the storage manager (Supabase renders them as WebP).
- Data: linked all 427 unlinked Register of Guardian records to `register-of-guardian-sc/<file>` (294 distinct scans, all exact) and corrected its record count from 157 to 428. The row fixed by hand was left alone.
- Data: new tab "Agenoria" under Slave Merchant Trade for the one record tagged with that vessel (`collection_tag` normalized to `agenoria`, set up like John Brown & Co.). The parent's count is now 1,645.

**Next actions**
- About 430 back-of-page scans (`…b` files) in `register-of-guardian-sc` aren't linked to any record. Records hold one image each; left as is for now.

## 2026-10-04T20:01Z: "Coming Soon" collections are importable, Upload Images is a full storage manager

Twenty-eight collections (21 tabs, plus 7 empty state collections) had no table, so they showed "Coming Soon" and couldn't be filled: Import to Existing only listed collections with a table, and Create New refused their slugs. The Upload Images page's "Add folder" only changed the upload destination in the browser, so a folder vanished on refresh if nothing was uploaded into it. Both are fixed, along with a bug that made records imported into a shared-table tab invisible.

**Minor updates**
- Placeholder collections appear under Import to Existing, marked *Empty*. The wizard suggests where their records go: the table their sibling tabs share, with a tag (the 10 slave-merchant tabs go to `slave_merchants` with `collection_tag = aaron_lopez`, etc.; Alabama and Louisiana go to `slave_importation` with `state = alabama`/`louisiana`), or a table of their own (Native American agencies, NC/SC, the state collections). The new `link-collection` action points the collection at its table only if it still has none. The collections stay live.
- Imports into a tab that shares its table now write the tab's tag on every row. Before, rows went in without it and never showed in the tab unless the spreadsheet happened to carry a matching column.
- Record counts (and parents' totals) re-sync after every import.
- `create-table` accepts a file whose only columns are built-ins, and creates the table whenever it doesn't exist yet.
- Removed the orphaned duplicate tab `ms-persons-of-color-passports`: its parent didn't exist, and it showed the same 97 records as the live "Mississippi Passport & Slave Affidavits" tab. The records are untouched.
- Upload Images is now a file manager: buckets → folders → files with thumbnails, current folder kept in the URL. Create, rename and delete buckets (delete only), folders and files. Names get the bucket cleanup (lowercase-hyphen); file renames keep their name and extension.
- Renaming a file or folder moves every object and rewrites every collection record's `image_path` link (any of the three stored formats) to match, so no image breaks. Deletes show how many records link to what's going and need the name typed for folders, buckets and anything linked.
- `forum-media` and `family-tree-media` are view-only in the manager. Their bucket names now come from `lib/storage/names.ts`.
- New buckets are always public, and any file type can be uploaded. Uploads flag names already in the folder (Replace / Skip) instead of silently overwriting.
- "Attach to records" has two modes. *Add new records from a spreadsheet* runs the import wizard with the upload folder already in its image pool, so records and scans go in together. *Link to existing records* works as before.
- Storage actions moved out of `/api/admin/import` into `/api/admin/storage` (which existed but was unused).
- Verified: typecheck, production build, lint (same 11 pre-existing errors, none new). Reference finding and rewriting were checked read-only against live data (renaming `slave-importation/kentucky` would update all 273 Kentucky links). Bucket/folder/file create, list, rename, delete and the overwrite guard were run end to end in a throwaway bucket, since deleted. Logged-out requests to the storage API get 403.

**Next actions**
- Click through Upload Images and a placeholder import while logged in as an admin (not yet done in a browser).
- The import wizard's image step and the record editor's image picker still list folders with the older `list()` call, which may cap very large folders; switch them to the paged listing in `lib/storage/objects.ts`.
- Most of the 7 empty state collections will get tabs: create each tab with Create New Collection (parent = the state collection) rather than importing into the state collection itself.

## 2026-09-27T20:07Z: Security upgrades, npm audit down from 26 findings to 0

Next.js 16.1.6 carried about 30 advisories, including two critical remote-code-execution bugs (one in the image optimizer) and several middleware/proxy bypasses. That matters here because `middleware.ts` is what sends logged-out visitors away from `/admin` and `/dashboard`. `xlsx` 0.18.5 had a prototype-pollution bug and a ReDoS when reading crafted files. npm no longer carries fixed versions, because SheetJS now publishes only from its own CDN.

**Minor updates**
- Next.js and `eslint-config-next` 16.1.6 → 16.3.6, still pinned to exact versions. The 16.2 and 16.3 notes call for no app changes, and the app's own `error.tsx` and `not-found.tsx` mean 16.2's new default error page never shows.
- `xlsx` 0.18.5 → 0.20.3, installed with SheetJS's documented command from `cdn.sheetjs.com`. The lockfile pins its sha512 integrity hash.
- `npm audit fix` cleared the rest within existing version ranges. Resend went 6.9.3 → 6.30.0, which drops the vulnerable `svix`/`uuid` chain; `ws`, `sharp` and `postcss` are updated too. Resend 6.30 marks `audienceId` as deprecated in favour of "segments", but still sends those calls to the same `/audiences/{id}/contacts` endpoints, so the newsletter is unaffected.
- Verified: typecheck, production build, and lint (the same 22 pre-existing issues as before, none new). The import, download and email tests pass on the new versions. On a dev server, pages load, logged-out visitors are sent from `/admin` and `/dashboard` to `/login`, and the admin API refuses them.

**Next actions**
- `middleware.ts` is a deprecated file convention in Next 16. It still works. The official codemod (`npx @next/codemod@latest middleware-to-proxy .`) renames it to `proxy.ts`, which runs on Node.js instead of Edge. Do this as its own change and test the logins.
- Move the newsletter's Resend calls from `audienceId` to segments before a future Resend major drops the deprecated field.
- The 22 old lint problems (11 errors) never block a deploy, because `next build` doesn't lint, but they're worth a cleanup pass.

## 2026-09-27T19:36Z: Bot protection on the public forms, and the booking email relay closed

The client kept getting contact-form spam from bots: random-letter names, random-string messages, and Gmail addresses stuffed with dots. The contact route's only defense was a rate limit, which a bot sending a few messages a day never hits. The same route also emailed a "Your Research Session is Booked" message to any address a caller named, with the caller's text placed straight into the HTML, so anyone could send Reparation Road–branded mail with their own links to strangers.

**Minor updates**
- Vercel BotID now guards the contact form, bookings and newsletter signup. It's invisible to people and turns away scripts and automated browsers. It fails open (logged) if BotID can't run, and a person it misreads is pointed to info@ instead of being silently dropped.
- The contact and booking forms got a honeypot field; the newsletter already had one. Bots that fill it get a normal-looking reply, and nothing is sent or saved.
- Bookings are created by a new `/api/bookings` route. It checks the session, date and time against the real options and the free slots, and builds the confirmation from the saved booking. The booking branch of `/api/contact` is gone.
- Everything a visitor types is escaped before it goes into an email, including the signup notice and welcome emails. `escapeHtml` moved to `lib/html.ts`.
- The booking page now shows which slots are actually taken. Bookings RLS only lets people read their own rows, so every slot used to look open and double bookings were possible.
- Booking dates are saved as the day the visitor picked. `toISOString()` used to save the day before for anyone east of UTC.
- Booking emails show dates like "Monday, October 5, 2026". Replies to the confirmation reach info@ instead of noreply@, and Adam's notification includes the booker's notes and replies go to the booker.

**Verified in production:** a request with no browser proof gets 403 on the contact and booking routes, so BotID is active and the project's OIDC token works. A real browser signed up for the newsletter normally. `bookings_lockdown.sql` has been run.

**Next actions**
- Done: the Next.js and `xlsx` advisories were fixed in the security upgrade above.

## 2026-09-27T18:47Z: Import wizard types columns from every row and checks before writing

Importing "Register of Free Persons" failed on every batch (`invalid input syntax for type integer: "7months"`, then `"-"`), so nothing was imported. The wizard typed each column from only the first 20 rows, which made `age` and `date_when_entered_the_state` integer columns. Later rows held values like "7months" and "-", and one bad value failed its whole 500-row batch. The wizard now types columns from every row, checks the file against the real table before writing anything, and reports problems by spreadsheet row.

**Minor updates**
- New columns are typed from every row. A column is a whole number only if every value is a clean whole number (no leading zeros, fits `integer`); anything else stays text, exactly as written. Each new column's type can be changed on the Mapping step, which also says why a number-looking column stayed text.
- The Preview step checks every row against the target table's real column types and NOT NULL columns (read from PostgREST's OpenAPI description) before anything is written. Problems are listed with spreadsheet row numbers. A number or yes/no column can be converted to text in one click, without losing data, and the wizard warns when that column sets the collection's document order.
- New collections are created as Drafts and published only once every record has landed, so a failed import no longer leaves an empty collection live. The Done step offers "Publish now" for Drafts.
- If the database still rejects a batch, it is split until the exact rows are found. The good rows land, and the rejected rows are reported by spreadsheet row and reason.
- The Done step can download the rejected rows as an .xlsx: "Why it failed" and "Original row" come first, then the file's own columns unchanged. When that file is imported back, the wizard skips the two helper columns, and a second round keeps pointing "Original row" at the master spreadsheet. The spreadsheet library loads only on click.
- Slugs are unique across the whole table. Appending used to restart at `-0`, and record pages look records up by slug.
- Blank cells in NOT NULL columns that have a default (e.g. `ocr_text` on older tables) now take the default instead of failing.
- Smaller fixes: whitespace-only cells and rows count as blank; an "ID" header maps to `source_id` instead of the uuid primary key; image names Excel stored as numbers now match; a blank cell no longer overwrites a value from another header mapped to the same column; a new collection's slug is checked for clashes up front.
- Images step: the committed-folders panel (with Auto-Match) sits below the storage browser again, not inside its header row, and stays visible while no folder is open.

**Next actions**
- Done: the register was re-imported as "Register of Free Person" (`register_of_free_person`, 4,114 records, published automatically). `age` and `date_when_entered_the_state` are text, with values like "7months" and "-" kept as written.
- Optional: drop the empty leftover table from the failed run (`DROP TABLE public.register_of_free_persons;`, 0 rows, no collection uses it), and consider renaming the collection to the plural.
- There's no test runner yet. The import rules in `lib/import/` are pure functions, ready for unit tests when one is added.
