# Agent B — Core (profile, matching, pipeline, API→DB)

## Scope (from CLAUDE.md)
- Owns `backend/app/profile/` (resume parsing, GitHub, skills taxonomy), `backend/app/matching/`
  (embeddings, scoring, reasons, optional LLM), `backend/data/skills.yaml`.
- Foundation assigns B as owner of the shared backend core too: `pipeline.py`, `api/`, `main.py`, `db.py`, `models.py`,
  `config.py`, `mock_data.py`, and `backend/requirements.txt`. `schemas.py` must keep matching the contract.
- Matching rules: score = 0.55·semantic similarity + 0.25·keyword/skill overlap + 0.20·preference fit, then
  +5 if deadline in 2–14 days, −15 if "senior"/"5+ years"/"staff" in title, −25 if not eligible by country and not remote,
  hidden if status=hidden. Clamp 0–100. Reasons from rules (max 4), missing_skills max 5.
- sentence-transformers `all-MiniLM-L6-v2` (CPU) with scikit-learn TF-IDF fallback; the app must never crash because of ML deps.
- LLM optional via `LLM_BASE_URL`/`LLM_API_KEY`/`LLM_MODEL` (OpenAI-compatible); skip if unset.

## Foundation notes (read before starting)
- Contract: `shared/contract.md` is **read-only**. Mirrors: `backend/app/schemas.py`, `frontend/src/api/types.ts`.
- Backend serves `shared/fixtures` while `USE_FIXTURES=true` (backend/.env). Fixture datetimes are rebased by
  whole days relative to the fixture `anchor` so deadlines stay in the future.
- Datetimes on the wire: `"YYYY-MM-DDTHH:MM:SSZ"` (use `schemas.UTCDateTime`). DB stores naive UTC.
- Errors are always `{"detail": str}` (handlers in `main.py`, incl. 422 flattening).
- Run backend python via `backend\.venv\Scripts\python.exe` (no activation needed). Tests: `cd backend; .venv\Scripts\python.exe -m pytest -q`.
- Frontend: `cd frontend; npx tsc --noEmit; npm run test`. `npm run dev:mock` = no backend needed (VITE_USE_MOCKS=true via `.env.mock`).
- No git commands during parallel phases. New deps -> list under "Deps added" below.

## What foundation provides for you
- Tables in `models.py`: Opportunity, MatchRow, UserState, Profile (id=1, stores full `resume_text`), SourceStatus, RefreshRun, AppMeta.
- `pipeline.py`: signatures + docstrings for `run_refresh`, `scheduled_refresh`, `collect_all`, `dedupe`, `store`, `score_all`.
- Routers in `api/` currently read `mock_data.store()`; each has a `TODO(B-core)` to switch to the DB when `USE_FIXTURES=false`.
- Scheduler wiring in `main.py` is gated by `ENABLE_SCHEDULER` (default false) until the pipeline exists.
- `tests/test_api_smoke.py` covers every endpoint against fixtures — keep it passing (or add a DB-backed twin).

## Status
**Done** (all of Agent B's brief):
- **Profile** (`app/profile/`): `skills.yaml` taxonomy (262 skills, 8 categories, aliases + case-sensitive / list-context
  forms for ambiguous words like React, Go, C, R, Spring); resume parsing with pypdf (per-page error isolation, plain +
  layout extraction, ligature / soft-hyphen / letter-spacing repair, encrypted + scanned + corrupt PDFs -> clean 400s),
  skills, graduation year, section headings and project titles; GitHub ingestion (own non-fork repos, bytes-weighted
  languages, topics, 1500-char cleaned READMEs of the top 6 by stars/recency, 24 h cache, optional `GITHUB_TOKEN`,
  rate-limit fallbacks); preferences merge/validation; "profile document" builder (summary first, resume, then GitHub).
- **Matching** (`app/matching/`): MiniLM embedder lazy-loaded once (CPU) + SQLite embedding cache keyed by opportunity id +
  text hash + model, automatic TF-IDF fallback (import failure, offline first run, embedding error, or
  `EMBEDDING_BACKEND=tfidf`); exact CLAUDE.md formula and modifiers (`scoring.py`, pure + deterministic, `now` injected);
  rule-based reasons (max 4) and missing skills (max 5, ranked by frequency across the top-100 matches); optional LLM
  re-rank of the top 30 (`llm.py`); full rescore on every profile change.
- **Pipeline** (`pipeline.py`): dynamic registry import, concurrent collectors (`gather(return_exceptions)` + per-collector
  timeout), normalize (canonical tags, skills mined from title/description when tags are sparse, deadline/source
  consistency), dedupe, upsert, scoring, SourceStatus + RefreshRun bookkeeping, APScheduler + startup catch-up.
- **API**: every endpoint is DB-backed and per contract (filters, sort, paging, `q`, state PATCH, stats, sources, refresh
  run status, ICS). Fixture mode = same endpoints over a mock DB seeded from `shared/fixtures` (`seed.py`).
- **Tests**: `pytest -q` -> 138 passed at last run (mine + Agent A and foundation tests). Mine: `test_profile.py`, `test_matching.py`,
  `test_pipeline.py`, `test_api.py`, `test_api_smoke.py` (fixture-mode twin), helpers in `tests/helpers.py`
  (hand-written minimal PDF generator, FakeCollector, opportunity builder).
- **Verified live**: uvicorn in fixture mode (seed, endpoints, PUT /profile -> background rescore with the real MiniLM model while
  the server stayed responsive); real model load = ~25 s first time (download), cached afterwards.

**Not done / limits**
- `manual_skills` has no API to set it (contract has no field); it is only ever empty.
- Cross-run fuzzy dedupe: fuzzy dedupe only compares items fetched in the same run. If source B was down in the run where
  A's copy of a posting was first stored, A's and B's copies can both live in the DB once B comes back (exact-URL duplicates
  are always merged by id).
- The optional LLM re-rank has only been tested against mock transports (no key available).
- No real-network refresh was run against Agent A's collectors (only fake collectors, as per the brief).
- `app/mock_data.py` is now unused dead code (replaced by `seed.py`); I could not delete it (deletion was blocked in this
  session). Safe to remove in the integration phase.

## How to run
```powershell
cd backend
.venv\Scripts\python.exe -m pytest -q                      # all tests (temp DB per test, TF-IDF, no network)
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
```
- `USE_FIXTURES=true` (current default in `.env.example`): serves `var/oppradar_mock.db`, wiped + re-seeded from
  `shared/fixtures` on every start. No scheduler, no GitHub calls. `GET /api/health` -> `"mock": true`.
- `USE_FIXTURES=false`: real DB `var/oppradar.db`. Startup: stale queued/running runs are failed, the scheduler is started
  (`ENABLE_SCHEDULER=true`, every `REFRESH_INTERVAL_HOURS`), a refresh runs immediately if the DB is older than that, and
  a rescore runs if the stored scores belong to an older profile version.
- Trigger a refresh: `POST /api/refresh` then poll `GET /api/refresh/{run_id}` (or `scripts\refresh.ps1`).
- `EMBEDDING_BACKEND=tfidf` skips sentence-transformers entirely.
- LLM re-rank: set `LLM_BASE_URL` (e.g. `https://api.groq.com/openai/v1`, `http://localhost:11434/v1`), `LLM_MODEL`,
  optionally `LLM_API_KEY`.

## Deps added
- `numpy==2.4.6` pinned in `requirements.txt` (already installed transitively; now imported directly by `matching/embedder.py`).
  Nothing else new. (Tests generate their PDFs by hand, no reportlab.)

## Decisions
- **Datetimes are timezone-aware UTC in the DB** (changed from the foundation's "naive UTC"): sqlmodel 0.0.50 maps `datetime`
  columns to `UTCDateTime`, which raises on naive values. `models.utcnow()` now returns aware UTC; `schemas.to_utc` accepts both.
- **Fixture mode is a real DB**, not an in-memory store: same code path as production, own file (`oppradar_mock.db`),
  re-seeded each start (state edits do not survive restarts, as before). `mock_data.py` -> `seed.py`.
- **Scheduler default** `ENABLE_SCHEDULER=true`, but it is never started in fixture mode.
- **Expired** is derived at query time from `deadline < now` (no stored flag, so it can never go stale); `include_expired=false`
  by default per contract. Stats ignore expired items that are still `new` (noise) but keep tracked ones in `by_status`.
- **`new_since_last_visit` uses `first_seen_at`**, not `fetched_at`: upsert refreshes `fetched_at` on every run, so counting it
  would make everything "new" after each refresh. (`fetched_at` in the API = time of the latest fetch.)
- **Preferences**: the brief's names map to the contract's: `preferred_countries` -> `countries`, `include_keywords` ->
  `keywords` (both accepted on PUT). `min_stipend` and `hackathon_mode` are NOT in the contract's `Preferences`; they are
  accepted on PUT, stored, and used by scoring, but not returned by GET /profile (see Requests).
- **Fuzzy dedupe guards** (beyond "same org + title ratio > 90"): same `type`, same numbers in the title ("Summer 2026" vs
  "2027"), and not two different non-remote cities. Without them near-identical titles that are distinct postings would merge.
- **Scoring details the spec left open**: semantic similarity is calibrated per backend (MiniLM raw cosine 0.15..0.75 -> 0..1,
  TF-IDF 0..0.30 -> 0..1); overlap = matched tags / max(3, min(#tags, 8)) + 0.15 per profile keyword hit (max 2);
  preference fit = weighted type / role (rapidfuzz) / location / graduation-year fit (+ hackathon_mode, min_stipend when set),
  x0.25 if an exclude keyword hits. Modifiers use regexes `senior|sr|staff|N+ years` on the title only.
- **Profile embedding**: MiniLM only reads ~256 tokens, so the profile document is chunked (<= 6 chunks, ~900 chars) and the
  chunk embeddings are averaged (first chunk = roles/skills summary, weight 2).
- **LLM**: runs after base scores are stored, as a detached background task (never blocks a response); 15 s per request,
  90 s total, 4 concurrent; verdict stored in `MatchRow.llm_adjust/llm_summary/llm_key` and re-applied on rescore while the profile
  + listing text are unchanged. Only skills / roles / graduation year / countries are sent to the endpoint (no resume text).
- `ICS`: `DTEND` = deadline as in the contract (foundation used +30 min); fixed an invalid `\;` escape.
- `conftest.py`: an autouse fixture gives every test its own SQLite file, disables scheduler/LLM/GitHub token and
  forces TF-IDF so tests never download or load the model.

## Requests
- **Contract / schemas.py (foundation)**: add optional `min_stipend: string | null` and `hackathon_mode: "online" | "offline" | "both"`
  to `Preferences` (they exist in the original brief; matching already honours them when present in the stored preferences).
- **Contract**: `description` is validated `max_length=4000` by `schemas.Opportunity`, so a collector that builds an item with a
  longer description raises inside `normalize()` and `Collector.collect()` silently drops the item. Collectors should truncate
  (`description[:4000]`) before constructing `Opportunity`. (Agent A)
- **Agent A**: `Collector.type`/`name`/`enabled` are read live from the registry by `GET /api/sources` and the pipeline, so keep
  `key` stable. Items' `source` should equal the collector `key`.
- **Integration**: flip `USE_FIXTURES=false` once the frontend no longer needs the mock data; delete `app/mock_data.py`.
