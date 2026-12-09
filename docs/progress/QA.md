# QA — tests, fresh-clone check, README, scripts

## Scope
Owns `backend/tests/**`, frontend tests (`frontend/src/**/*.test.tsx`, `frontend/src/test/`, `frontend/vitest.config.ts`),
`README.md`, `scripts/**`.

## Done
### Frontend tests (Vitest + Testing Library, jsdom)
- `vitest.config.ts` (new; reuses `vite.config.ts` via `mergeConfig`, so the build config is untouched). Node env by default;
  component tests opt into jsdom with a `// @vitest-environment jsdom` docblock.
- `src/test/setup.ts`: jest-dom matchers, cleanup, `toast.dismiss()` between tests (sonner's store is module-level),
  shims for `matchMedia`, `IntersectionObserver`, `ResizeObserver`, pointer capture.
- `src/test/utils.tsx`: `makeOpp()`, `inDays()`, `installFakeApi()` (stubs `fetch` with an in-memory backend, so the real
  `api/client.ts` query strings and optimistic updates run; `failPatches` switch for error paths), `renderWithProviders()`
  (QueryClient + MemoryRouter + Toaster + a `data-testid="location"` probe for URL assertions).
- `components/OpportunityCard.test.tsx` (20): badge red <3 d / amber <7 d / green / grey Rolling / Closed / "~" inferred,
  incl. both sides of the 3- and 7-day boundaries; Contact hidden with no contact or person-only contact, priority
  email (mailto, same tab) > LinkedIn > website (new tab, noopener); Apply href/target/rel/accessible name, always present;
  Save/Unsave and the status select send the right PATCH; title click opens `?id=`.
- `pages/FeedPage.test.tsx` (8): defaults (India-or-remote, score), type segment, remote switch, due chips (toggle off),
  min-score slider, status (adds include_expired), sort, country (`?country=any` / explicit), deep-link restore,
  Reset keeps sort and `?id=`, junk URL values sanitised/clamped, empty state + Clear filters.
- `pages/TrackerPage.test.tsx` (5): board-only status query + column placement; keyboard drag (dnd-kit KeyboardSensor with
  faked column geometry) Saved -> Applied PATCHes and moves optimistically + "Moved to Applied" toast; Undo moves it back;
  drop on the same column sends nothing; server error rolls the card back and shows the detail.
  Mutation check: removing `setStatus` from `TrackerPage.onDragEnd` makes 3 of these fail.
- Result: `npm run test` 52 passed (19 existing + 33 new), stable over 3 runs; `npx tsc --noEmit` clean.

### Backend tests
- Every endpoint already had a test. Added `tests/test_api_edges.py` (31 cases): detail == list item for every item;
  clean 404s for odd ids; empty PATCH keeps state; non-ASCII notes round-trip (emoji / Devanagari / ₹); malformed
  PATCH bodies -> 422 string detail; unhide returns an item to the feed; list param bounds (limit 0/201, offset -1,
  min_score, due, sort, status, remote) -> 422; offset past end; `stats?since=garbage` -> 422; refresh with unknown source /
  invalid JSON; empty PUT /profile is a no-op; ICS empty calendar, excluded statuses / rolling, CRLF + 75-octet folding;
  404/405 shapes; CORS preflight for both Vite origins and rejection of others.
- Result: `pytest -q` 238 passed.

## Fresh-clone test (2026-12-09, Windows PowerShell 5.1.26100, Python 3.11, Node 26)
Deleting the real `backend\.venv` / `frontend\node_modules` was refused by the session's permission settings, so the test
ran on a copy of the working tree in the session scratchpad, without `.venv`, `node_modules`, `var`, `dist`, `.git`
or `backend\.env` (the same as a clone).
- `powershell -ExecutionPolicy Bypass -File scripts\setup.ps1`: exit 0. Venv, CPU torch, requirements, `.env` created,
  npm packages, `backend import OK`. Second run: exit 0 (idempotent, `.env` kept).
- In the copy: `pytest -q` 238 passed, `npx tsc --noEmit` clean, `npm run test` 52 passed, `npm run build` OK.
- `scripts\dev.ps1`: both windows started. `/api/health` = `{"mock": false}`, Vite served the app and proxied `/api`. On an
  empty DB the startup catch-up refresh ran: all sources reported, 5,382 items stored and being scored. Windows closed after.
- **Found and fixed:** `test_empty_profile_put_is_a_no_op` (mine) was timing-dependent. An empty PUT bumps
  `updated_at`, and the test passed only when both calls fell in the same second. It now compares everything except `updated_at`.
- **Changed `setup.ps1`:** `npm ci` when `package-lock.json` exists (exact versions, never rewrites the lockfile),
  `npm install` otherwise. Clear error if `npm` is missing. Hint to close a running dev window if `npm ci` fails
  (it deletes `node_modules`, which Vite locks on Windows).
- Not exercised: a machine *without* Python 3.11 / Node (error paths only reviewed); the ZIP-download `Unblock-File` case.

## README
`README.md` (new): prerequisites, setup, run (+ mock mode, refresh script, tests), `.env` settings, adding companies
to `companies.yaml` (format, token from board URL, `verify_companies`), optional LLM (Groq / Gemini / OpenRouter / Ollama),
troubleshooting (execution policy + ZIP Unblock-File, py launcher, torch CPU wheel / DLL / TF-IDF fallback, port in use,
proxy errors, fixture mode, source errors, encoding, resetting data).

## Deps added (frontend devDependencies, pinned)
`jsdom 31.0.1`, `@testing-library/react 16.3.3`, `@testing-library/dom 10.4.2`, `@testing-library/user-event 14.6.14`,
`@testing-library/jest-dom 8.0.0` (installed with `npm install -D`, which writes `package.json`/`package-lock.json`).

## Notes / requests
- `POST /refresh {"sources": ["typo"]}` silently finishes "done" with nothing run. A 422 listing valid keys would be
  friendlier (Agent B / integration). Current behaviour is pinned in a test so a change is deliberate.
- `config.Settings.USE_FIXTURES` defaults to `True` while `.env.example` says `false`; a missing `.env` therefore means
  mock data. `setup.ps1` always creates `.env`, so this only bites a manual setup.
