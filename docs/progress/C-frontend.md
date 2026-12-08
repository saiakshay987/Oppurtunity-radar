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
- Done: —
- Not done: everything

## How to run
## Deps added
## Decisions
## Requests
