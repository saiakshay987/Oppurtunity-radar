# Agent D — 3D (opportunity galaxy)

## Scope (from CLAUDE.md)
- Owns ALL 3D code in `frontend/src/three/`.
- The 3D "opportunity galaxy": three + @react-three/fiber + @react-three/drei + @react-three/postprocessing.
- 3D must lazy-load and degrade to a 2D gradient if WebGL is unavailable. Respect `prefers-reduced-motion`.
- Type colors: hackathon = violet, internship = cyan, job = blue, event = amber; accent violet → cyan.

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
- Public API (keep stable): `src/three/index.ts` exports `OpportunityGalaxy` and `OpportunityGalaxyProps`
  `{ items: OpportunityWithMatch[]; selectedId?: string; onSelect(id: string): void; filterType?: OppType }`.
  Current implementation is a 2D gradient stub in `OpportunityGalaxy.tsx`.
- Versions are pinned for **React 18**: three 0.170.0, @react-three/fiber 8.18.0, drei 9.122.0, postprocessing 2.19.1
  (fiber 9 / drei 10 require React 19 — do not upgrade).
- Colors: `TYPE_COLORS` / `ACCENT` in `@/lib/theme` (read-only for you; owned by C).
- Dev without backend: `npm run dev:mock`. Build a throwaway preview route only inside `src/three/` if needed.

## Status
- Done: —
- Not done: everything

## How to run
## Deps added
## Decisions
## Requests
