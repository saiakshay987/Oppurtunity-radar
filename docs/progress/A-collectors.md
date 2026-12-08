# Agent A — Collectors

## Scope (from CLAUDE.md)
- Owns `backend/app/collectors/` (one module per source + `base.py` + `registry.py`), `backend/data/companies.yaml`
  (Greenhouse/Lever/Ashby board tokens) and collector tests + recorded payloads in `backend/tests/fixtures/`.
- Collector rules: prefer official/public JSON APIs and RSS; HTML parsing only when no API exists.
  **Never scrape LinkedIn or X/Twitter.** Check robots.txt for HTML sources. UA `OppRadar/1.0 (personal, non-commercial)`.
  ≤ 1 req/s per host, timeout 20 s, 2 retries with backoff, 1 h disk cache. A failing collector logs its error and returns `[]`.
- Every collector has an offline test using a recorded payload in `backend/tests/fixtures/`.
- No Playwright/Selenium/headless browsers.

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
- `collectors/base.py`: `Collector` ABC (`key`, `name`, `type`, `enabled`, `async fetch(client) -> list[RawItem]`,
  `normalize(raw) -> schemas.Opportunity | None`, `collect()` that never raises), `RawItem`, `canonical_url()`, `make_id()`,
  and `PoliteClient` (`get_text`, `get_json`, `post_json`, `allowed(url)` for robots.txt). Pass
  `transport=httpx.MockTransport(...)` + `cache_dir=tmp_path` in tests (see `tests/test_polite_client.py`).
- `collectors/registry.py`: append instances to `COLLECTORS`.
- Use `dateparser`/`selectolax` for parsing; `deadline_source` must be `none` iff `deadline` is null.

## Status
- Done: —
- Not done: everything

## How to run
## Deps added
## Decisions
## Requests
