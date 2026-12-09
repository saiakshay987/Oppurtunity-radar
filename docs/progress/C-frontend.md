# Agent C — Frontend (UI, pages, tracker, timeline)

## Scope (from CLAUDE.md)
- Owns `frontend/src/components/`, `pages/`, `store/`, `hooks/`, `lib/`, `styles/`; foundation also assigns C
  `src/App.tsx`, `src/main.tsx`, `src/api/` (keep `types.ts` = contract) and `frontend/package.json`.
- Interactive cards (deadline, apply link, contact), Kanban tracker (@dnd-kit), deadline timeline, profile + sources pages,
  command palette (cmdk), toasts (sonner).
- UI direction: dark "mission control". Near-black #07080c, glass panels (backdrop-blur, 1px white/8% borders), accent gradient
  violet → cyan; type colors hackathon = violet, internship = cyan, job = blue, event = amber. Deadline badge: red < 3 days,
  amber < 7, green otherwise, grey "Rolling". Inter for UI, JetBrains Mono for numbers/countdowns. framer-motion; respect
  `prefers-reduced-motion`.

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
- Tailwind v4 (CSS-first, no tailwind.config.js): tokens in `src/styles/index.css` `@theme` → utilities like
  `bg-bg`, `bg-surface`, `text-fg-muted`, `border-line`, `text-hackathon`, `bg-internship/15`, `text-deadline-urgent`,
  plus `glass`, `glass-strong`, `bg-accent-gradient`, `text-accent-gradient`, `tabular`.
- `lib/theme.ts`: `TYPE_COLORS`, `deadlineLevel()`. `lib/queryClient.ts`.
- `api/client.ts`: `api.*` functions and hooks `useOpportunities`, `useOpportunity`, `useUpdateState` (optimistic),
  `useProfile`, `useUpdateProfile`, `useUploadResume`, `useStats(since)`, `useSources`, `useRefresh` + `useRefreshRun(runId)` (polls).
- Routes `/`, `/feed`, `/tracker`, `/timeline`, `/profile`, `/sources` are placeholder pages.
- Galaxy: lazy-load `@/three` (see comment in `src/three/index.ts`); never import from `src/three/*` internals.

## Status
- **Done** (all 10 items of the Phase prompt, on mock data):
  1. App shell: icon rail (bottom tab bar < md), top bar with search, Refresh button with per-source progress + sonner toast
     (`new_count`), Ctrl/Cmd+K cmdk palette (pages, actions, any opportunity), skip link, per-page ErrorBoundary + Suspense.
  2. Dashboard `/`: lazy `<OpportunityGalaxy/>` (React.lazy + Suspense + 2D-gradient fallback + error boundary), type legend that
     filters the galaxy, count-up stat tiles, "Closing soon" snap rail, "Top matches" grid.
  3. `OpportunityCard`: type chip, org logo (initials fallback), match ring, <=2 reasons, live deadline badge (exact date on
     hover/focus), Apply (`target=_blank rel="noopener noreferrer"`), Contact (email > LinkedIn > website, hidden if none), Save,
     status select, framer-motion 3D tilt (mouse only, off under reduced motion), skeleton with identical footprint.
  4. Detail drawer, URL-synced `?id=`: Esc closes, focus trap + focus restore, body scroll lock, reasons, missing-skill chips,
     eligibility/dates, contact block, notes (700 ms debounced PATCH, flushed on close), status stepper, single-event `.ics`.
  5. `/feed`: filters live in the URL (type segmented control, remote, country, min-score slider, due 3/7/30, status, sort, q),
     infinite scroll (IntersectionObserver + "Load more" fallback), framer `layout` transitions, empty/error/loading states.
  6. `/tracker`: @dnd-kit Kanban (Saved, Applied, OA, Interview, Offer/Rejected stacked in the last lane); optimistic move,
     undo toast, mouse + touch (long-press) + keyboard sensors (Space on the grip), screen-reader announcements.
  7. `/timeline`: 60-day scrollable strip and month-grid views, type-coloured dots -> drawer, day filter + agenda list, Export .ics.
  8. `/profile`: PDF dropzone with upload progress, skills chips, GitHub username + languages bar, preferences form, unsaved bar,
     "rescoring" toast that refetches scores after ~2.5 s.
  9. `/sources`: table with status dot, last run, counts, last error, per-source refresh.
  10. `npx tsc --noEmit`, `npm run build` and `npm run test` (13 tests) pass.
- **Not verified**: I had no browser tool in this session, so nothing was checked visually (layout at 375 px, tilt feel, drag
  feel, galaxy rendering). Verified instead: type-check, production build, every module transforms on the running dev server,
  unit tests. Please click through `npm run dev:mock` once.
- **Not done / limitations**
  - Skills cannot be persisted or removed: `PUT /profile` only accepts `github_username` + `preferences`. Skill chips are
    therefore "boost" toggles that write into `preferences.keywords`, plus editable chip inputs for keywords/exclude/roles/etc.
  - GitHub "top languages" bar uses equal-width segments in the API's order (no byte counts in the contract).
  - Real-mode resume upload progress uses XHR (fetch has no upload progress); only exercised against the mock.
  - Main JS chunk is ~529 kB (174 kB gzip), over Vite's 500 kB warning (react-query, router, framer-motion, cmdk/radix).

## How to run
```powershell
cd frontend
npm run dev:mock     # http://localhost:5173, no backend needed (VITE_USE_MOCKS=true)
npm run dev          # proxies /api to http://127.0.0.1:8000
npx tsc --noEmit; npm run test; npm run build
```
Deep links: `/feed?type=internship&remote=1&min=60&due=7&sort=deadline&q=ml`, any page + `?id=<opportunity id>` opens the drawer.

## Deps added
None (everything used was already in `package.json`). Note lucide-react v1 has no brand icons, so LinkedIn uses an inline SVG.

## Decisions
- Filters in the URL (shareable, Back works); drawer id in the URL (`replace` when switching items, push on first open).
- One shared 20 s ticker (`lib/clock.ts`) drives every countdown instead of one interval per badge.
- `useUpdateState` (api/client.ts) now patches plain lists, infinite lists and the detail cache optimistically; notes-only edits
  skip the list refetch.
- Mock backend (`api/mocks.ts`): refresh now progresses per source, returns 409 if one is running, fake `new` counts are
  deterministic (mock only).
- Custom `@utility glass*` is emitted after Tailwind's built-in border/bg utilities, so overriding those on a `glass` element
  needs `!` (e.g. `border-x-0!`).

## Requests
- **Backend/contract:** allow `skills` (add/remove manual skills) in `PUT /profile`; return per-language weights (or bytes) in
  `Profile` so the GitHub bar can be proportional.
- **Backend:** `/refresh` 409 body doesn't include the running `run_id`; including it would let the UI attach to the run.
