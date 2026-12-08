# Phase 0 — Foundation

## Done
- Folder layout, `shared/contract.md`, fixtures (40 opps + profile), backend skeleton serving fixtures,
  collector base + PoliteClient, pipeline signatures, frontend skeleton (Vite 8, React 18, TS strict, Tailwind v4),
  api types/client/mocks, galaxy stub, scripts, progress files.

## Verified
- `scripts\setup.ps1` runs clean; `python -c "import app.main"`; `pytest -q` (3 passed);
  `npx tsc --noEmit`; `npm run test`; `npm run build`; uvicorn + vite running, `/api/*` through the Vite proxy
  returns fixture data; CORS preflight from :5173 OK; `scripts\refresh.ps1` OK.

## How to run
- `powershell -ExecutionPolicy Bypass -File scripts\setup.ps1`
- `powershell -ExecutionPolicy Bypass -File scripts\dev.ps1` (or `-Mock` for frontend-only)
