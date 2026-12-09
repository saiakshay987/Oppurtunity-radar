# Integration — end-to-end working

Run on 2026-12-09 against live sources with a profile equal to: B.Tech CSE 3rd year (graduating 2028), AI/ML engineering, Python,
backend, competitive programming; hackathons + summer/remote-startup internships; India or remote.
Final state: `pytest -q` 207 passed · `npx tsc --noEmit` clean · `npm run test` 19 passed · `npm run build` OK.

## Start the app
```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1     # first time only (venv, pip, npm ci)
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1       # backend :8000 + frontend :5173 in two windows
# open http://localhost:5173  -> Profile (upload resume / GitHub / preferences), then Refresh
```
Manual: `cd backend; .venv\Scripts\python.exe -m uvicorn app.main:app --port 8000` and `cd frontend; npm run dev`.
Tests: `cd backend; .venv\Scripts\python.exe -m pytest -q` · `cd frontend; npx tsc --noEmit; npm run test; npm run build`.

**Manual step needed:** `backend/.env` is blocked for the agent (`.claude/settings.json` denies reading it), so it was NOT edited.
Set `USE_FIXTURES=false` and `ENABLE_SCHEDULER=true` in it yourself (`.env.example` is already updated). With `USE_FIXTURES=true`
the API serves the 40 mock items and no scheduler runs. `backend/var/oppradar.db` already holds the real data from the verification
run (5,382 items) and the profile described above (manual skills + preferences, no resume, no GitHub username).

## What changed
**Contract / backend (items 1–6)**
- `Preferences` gained `min_stipend` and `hackathon_mode`; `Profile` gained `manual_skills` and `github: {languages: [{name, weight}]}`
  (weights = share of code bytes); `PUT /profile` accepts `skills` (replaces the manual list, used by scoring). `shared/contract.md`,
  `schemas.py`, `frontend/src/api/types.ts` and the mock backend are in sync; Profile page has the new controls (manual-skill chips,
  hackathon format, minimum stipend, proportional language bar).
- `POST /refresh` 409 body = `{detail, run_id}`; the UI attaches to that run (`lib/refresh.ts`).
- One shared `PoliteClient` per run was already in `pipeline._run`; added a regression test (all collectors get the same instance).
- Dedupe: new `reconcile_with_db` folds a new-URL copy of a posting into the stored row (stable id/url/source, user state kept,
  richer fields fill gaps) with the same guards as the in-run dedupe. See "dedupe findings" below for two guard fixes.
- `ATSCollector.last_errors` -> `SourceRunResult.partial_errors` -> `SourceStatus.partial_errors` (new DB column, auto-migrated) ->
  `GET /sources` and a "N boards failed" expander on the Sources page.
- Deleted `backend/app/mock_data.py`; `.env.example` has `USE_FIXTURES=false`, `ENABLE_SCHEDULER=true`.

**Real-data checks (items 7–9)**
- Full refresh: 5,899 collected -> 5,382 stored (10 sources OK, 0 failed, 0 partial board errors, ~2.5 min incl. scoring with MiniLM).
- Per source (stored): simplify 3,289 · greenhouse 777 · ashby 503 · unstop 290 · lever 158 · devpost 152 · hn_hiring 116 · luma 44 ·
  devfolio 29 · mlh 24. By type: 3,473 internships, 1,454 jobs, 411 hackathons, 44 events.
- Deadlines: 540/5,382 have one (471 explicit: unstop 290, devpost 152, devfolio 29; luma/mlh 68 inferred = event start). ATS and Simplify
  listings publish no close date, so ~90 % of internships/jobs show "Rolling". Not fixable from the sources.
- Apply URLs (20 random, 1 req/s, project UA): 15 x 200; 5 non-200 are bot defences, not dead links (Workday 429 x2, TikTok 503 x2,
  Tesla 403). Not re-checked with a browser UA on purpose.
- Ranking sanity check found a real flaw and it was fixed (below). After the fix the top 15 are all India/remote-global roles:
  AI/ML Internship (404Minds, 99), AI Engineer Internship (Prysmiq), Python AI Internship (Sunfocus), Backend Developer Internship
  (BuildUForward), MACHINE AGE hackathon, AI Intern (Vortizo AI), SDE Internship (Innovynex) ... no sales roles.
- Timezones: API/DB are UTC `...Z`; the UI formats with date-fns in the browser zone. Verified in headless Edge forced to
  Asia/Kolkata: an Unstop deadline stored as `2026-12-09T18:29:00Z` renders "Wed, 9 Dec 2026 · 23:59 GMT+5:30, 13h 17m left" (red badge
  <3 d). `fullDate` now appends the offset. Tests: `frontend/src/lib/timezone.test.ts` (IST/UTC/US), `parse_dt` +05:30 test.

**Frontend (items 10–12)** — screenshots taken with headless Edge over CDP (software GL) of Dashboard, Feed, Tracker, Timeline, Profile,
Sources and the drawer at 1440 and 375 px; scratch driver was not committed. Fixed what they showed:
- Timeline overflowed horizontally at both widths (invisible nowrap DeadlineBadge tooltips at the right edge) -> tooltip is
  `display:none` until hover/focus and right-aligns in the agenda.
- Dashboard "Closing soon" rail: first card snapped flush against the nav rail and the left arrow covered card text at scroll 0 ->
  `scroll-px` padding, arrows only show when there is something to scroll.
- Dashboard hero text was unreadable over the stars on 375 px -> taller hero + stronger overlay on small screens.
- Tracker: 5th column (Offer/Rejected) was clipped at 1440 -> narrower min column width at `lg`.
- After the fixes: no horizontal overflow on any page/width, 0 console errors.
- Galaxy: wired on the Dashboard (lazy, WebGL fallback, `useMemo`'d items, selection = the `?id=` drawer state). Verified by a real
  mouse hover + click on a node in headless Edge: tooltip appeared, URL became `?id=<id>`, the drawer opened with the same title.
  The demo (`three/demo.*`) is deleted; there was no `/galaxy-demo` route in `App.tsx`.
- Bundle: main chunk 529 kB -> 44 kB (vendor split via `build.rolldownOptions.output.codeSplitting`: react 143, motion 171, router 39,
  query 36, cmdk 52; pages were already lazy). Only `three` (686 kB, loaded only by the Dashboard galaxy, not preloaded) is above 500 kB;
  warning limit raised to 700 for that reason.
- Feed: default "India or remote" chip (= API `country=IN`, i.e. India, GLOBAL, or remote with no country restriction). URL: no param
  = India, `country=any` = anywhere. Simplify share of the top 100 with no filter: 63 -> 5; with the chip: 3.

## Dedupe findings (item 4)
- All 624 fuzzy merges in the live data were **within one source**; cross-source fuzzy duplicates are ~absent (the 26 "collisions" are
  exact same-URL ids, already merged by id). 3 near-misses were blocked by city names ("SF; NYC" vs "San Francisco", "NYC" vs "New York,
  NY (HQ)", "Gurgaon" vs "Gurugram"): added a small city-alias table and multi-city (`;`) comparison -> 2 more cross-source merges.
- Bug in the existing guard: `ratio > 90` merged different roles ("Software Engineering Intern, Frontend" vs ", iOS"). Titles must now
  have the same words (case/punctuation/order-insensitive) or ratio >= 97. Merges went 624 -> 488; stored items 5,243 -> 5,382.

## Scoring calibration (item 7) — what I changed and why
First top 15 had 8 roles a person in India cannot take: "Remote in USA/Canada" (formula exempted every remote item from the country
penalty) and on-site Doha/Belgrade/LA (country not detected). Changes:
1. `scoring.py`: the -25 country penalty now also applies to remote items whose country list is known and excludes the user (remote with
   no/GLOBAL list is still eligible). CLAUDE.md amended; tests updated. 1,116 remote items are country-restricted, ~1,000 exclude India.
2. `extract.detect_countries`: US full state names ("North Carolina", "Florida; Georgia"), `LA`, Qatar/Doha, Serbia/Belgrade, Saudi,
   Greece, Hungary, Bulgaria.
3. "Missing skills" no longer suggest `domain`/`soft` taxonomy entries (Hiring, Startups, Communication...).
No thresholds in `jobs_common.py` were changed: no irrelevant (sales / non-AI) role reached the top 15, so they were not the problem.

## Still weak
- Rolling deadlines: ~90 % of internships/jobs have none (sources do not publish one). Countdowns/timeline mostly show hackathons.
- 90 on-site items still have no country (odd locations, e.g. campus building names); they count as eligible.
- Merged remote postings that differ only by country (Mozilla "Remote Germany/France/UK") become one card whose link is one country's.
- The galaxy shows the top 200 by score (API page limit), not all 5,382, while the hero says "5382 opportunities in orbit". "New today" is
  5,382 after the first refresh (everything is new).
- Sources page "Items (last run)" counts what collectors returned (5,899), before dedupe (5,382 stored).
- Real GPU frame rate of the galaxy is still unmeasured (headless Edge ran software GL, quality tier 1).
- Resume + GitHub were not exercised on real data (none available); the profile used manual skills + preferences only. LLM re-rank
  untested against a real endpoint. Apply-link check covers 20 URLs only.
- Commit includes `.claude/settings.json` (project permission rules, no secrets).
