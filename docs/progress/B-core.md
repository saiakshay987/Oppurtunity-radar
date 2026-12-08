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
- Done: —
- Not done: everything

## How to run
## Deps added
## Decisions
## Requests
