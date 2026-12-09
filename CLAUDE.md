# OppRadar — Personal Opportunity Tracker

Every Claude Code agent working in this repo MUST read this file first and follow it.
It is the single source of truth. If something here conflicts with a prompt, this file wins
unless the prompt explicitly says it overrides a section.

## What we are building
A personal web app that collects hackathons, internships (summer + remote startup roles) and
networking events from public sources, ranks them against the owner's resume, GitHub profile and
role preferences, and shows them as interactive cards (deadline, apply link, contact) plus a
3D "opportunity galaxy", a Kanban application tracker and a deadline timeline.

Single user, runs locally on **Windows 11**. No auth needed.

## Stack (fixed — do not swap)
- **Backend:** Python 3.11+, FastAPI, Uvicorn, SQLModel + SQLite, httpx (async), selectolax,
  pypdf, dateparser, APScheduler, pydantic-settings, PyYAML, rapidfuzz,
  sentence-transformers (CPU, model `all-MiniLM-L6-v2`) with scikit-learn TF-IDF fallback.
- **Frontend:** Vite + React 18 + TypeScript (strict), TailwindCSS, framer-motion,
  three + @react-three/fiber + @react-three/drei + @react-three/postprocessing,
  TanStack Query, zustand, react-router, @dnd-kit/core, cmdk, lucide-react, sonner (toasts),
  date-fns.
- **Ports:** backend `http://127.0.0.1:8000`, frontend `http://localhost:5173`.
  Vite proxies `/api` → backend.

## Windows rules (important)
- Shell is **PowerShell**. Never write bash-only scripts. Run scripts are `.ps1` files in `scripts/`.
  Do not chain with `&&` (breaks in Windows PowerShell 5.1); use separate lines or `;`.
- Python venv: `py -3.11 -m venv backend\.venv` then `backend\.venv\Scripts\Activate.ps1`.
- Always `open(..., encoding="utf-8")` and `Path.read_text(encoding="utf-8")`
  (Windows default encoding is cp1252 and breaks on emoji or non-ASCII text).
- Use `pathlib.Path` everywhere; never hardcode `/` or `\`.
- Torch: install the CPU wheel (`pip install torch --index-url https://download.pytorch.org/whl/cpu`)
  before sentence-transformers. If import fails at runtime, fall back to TF-IDF. The app must
  never crash because of ML deps.
- No Playwright/Selenium/headless browsers. HTTP + HTML/JSON parsing only.

## Repo layout and ownership
```
oppradar/
  CLAUDE.md
  shared/
    contract.md                 # API + data contract (owner: Phase 0, read-only afterwards)
    fixtures/opportunities.json # 40 realistic MOCK opportunities matching the contract
    fixtures/profile.json
  backend/
    app/
      main.py                   # FastAPI app, CORS, router mounting, scheduler start
      config.py                 # pydantic-settings, reads backend/.env
      db.py  models.py  schemas.py
      api/                      # routers: profile, opportunities, refresh, stats, sources, export
      collectors/               # one module per source + base.py + registry.py   (Agent A)
      profile/                  # resume parsing, github, skills taxonomy          (Agent B)
      matching/                 # embeddings, scoring, reasons, optional LLM       (Agent B)
      pipeline.py               # run collectors -> normalize -> dedupe -> store -> score
    data/companies.yaml         # Greenhouse/Lever/Ashby board tokens               (Agent A)
    data/skills.yaml            # skills taxonomy + aliases                          (Agent B)
    tests/  tests/fixtures/     # recorded source payloads for offline tests
    requirements.txt
    .env.example
  frontend/
    src/
      api/                      # client.ts, types.ts (mirror of contract), mocks.ts
      three/                    # ALL 3D code                                        (Agent D)
      components/ pages/ store/ hooks/ lib/ styles/                                  (Agent C)
  scripts/setup.ps1  scripts/dev.ps1  scripts/refresh.ps1
  docs/progress/<agent>.md      # each agent logs status, decisions, blockers here
```
During parallel phases an agent may ONLY edit files in the folders it owns, plus its own
`docs/progress/<agent>.md`. Need a change elsewhere? Write it under "Requests" in your
progress file and continue with a local workaround.

**During parallel phases nobody runs git commands** (concurrent commits collide on `index.lock`).
Commits happen only in the integration phase.

New dependency needed during a parallel phase? Install it and add it to
`docs/progress/<agent>.md` under "Deps added". Do not edit `requirements.txt` or `package.json`
directly, except the owner listed in the prompt.

## Data contract (summary — full detail in shared/contract.md)

### Opportunity
| field | type | notes |
|---|---|---|
| id | str | sha1 of canonical URL (lowercased, tracking params stripped) |
| source | str | collector key e.g. `greenhouse`, `devpost` |
| type | enum | `hackathon` \| `internship` \| `job` \| `event` |
| title, org | str | |
| org_logo | str? | URL |
| url | str | **direct application / registration link** |
| contact | object? | `{email?, website?, linkedin?, person?}` — extracted when present |
| description | str | plain text, max 4000 chars |
| location | str? | |
| is_remote | bool | |
| countries | list[str] | ISO codes when known; `["IN"]`, `["US"]`, `["GLOBAL"]` |
| compensation | str? | stipend/salary/prize pool as displayed text |
| tags | list[str] | normalized skills/keywords |
| posted_at | datetime? | |
| deadline | datetime? | registration/application close; null = rolling |
| deadline_source | enum | `explicit` \| `inferred` \| `none` |
| starts_at, ends_at | datetime? | events + hackathons |
| eligibility | str? | e.g. "students only", "India", "team of 2-4" |
| fetched_at | datetime | |

### Match (computed per opportunity for the current profile)
`score` (0–100 int), `reasons` (list[str], max 4, human readable), `missing_skills` (list[str], max 5),
`llm_summary` (str?, only if LLM enabled).

### UserState
`status`: `new | saved | applied | oa | interview | offer | rejected | hidden`, `notes`, `updated_at`.

### API (all JSON, prefix `/api`)
- `GET  /health`
- `GET  /profile` · `PUT /profile` (github_username, preferences) · `POST /profile/resume` (multipart PDF)
- `GET  /opportunities?type=&q=&remote=&country=&min_score=&status=&due_within_days=&sort=score|deadline|posted&limit=50&offset=0`
  → `{items: OpportunityWithMatch[], total}`
- `GET  /opportunities/{id}` · `PATCH /opportunities/{id}/state` `{status?, notes?}`
- `POST /refresh` → `{run_id}` · `GET /refresh/{run_id}` → `{status, per_source: {...}, new_count}`
- `GET  /stats` → counts by type, by status, due this week, new since last visit
- `GET  /sources` → per collector: enabled, last_run, last_count, last_error
- `GET  /export/calendar.ics` — deadlines of saved/applied items

`OpportunityWithMatch` = Opportunity fields + `match` + `state`.

## Collector rules (ethics + robustness)
- Prefer official/public JSON APIs and RSS. HTML parsing only when no API exists.
- **Never scrape LinkedIn or X/Twitter**. They are only ingested via email alerts (optional stretch goal).
- Check robots.txt for HTML sources. Identify with User-Agent `OppRadar/1.0 (personal, non-commercial)`.
- At most 1 request/second per host, timeout 20s, 2 retries with backoff, cache responses 1h on disk.
- A failing collector logs its error to the sources table and returns `[]`. It must never break the run.
- Every collector has an offline test using a recorded payload in `backend/tests/fixtures/`.

## Matching rules
score = 0.55·semantic similarity(profile, opportunity) + 0.25·keyword/skill overlap + 0.20·preference fit,
then modifiers: +5 if deadline in 2–14 days, −15 if "senior"/"5+ years"/"staff" in title,
−25 if not eligible by country and not remote, hidden if status=hidden. Clamp 0–100.
*Integration amendment:* the country penalty also applies to remote items whose country list is known and excludes the user
("Remote in USA"); remote items with no / GLOBAL country list stay eligible.
Reasons come from rules ("Matches your Python, PyTorch", "Remote · open to India", "Closes in 4 days").
LLM is **optional**: OpenAI-compatible endpoint via env `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`
(works with Groq, Gemini's OpenAI-compat endpoint, OpenRouter, or local Ollama). If unset, skip it.

## UI direction
Dark, modern "mission control" look. Near-black background (#07080c), glass panels
(backdrop-blur, 1px white/8% borders), one accent gradient (electric violet → cyan),
type colors: hackathon = violet, internship = cyan, job = blue, event = amber.
Deadline badge: red < 3 days, amber < 7, green otherwise, grey "Rolling".
Font: Inter for UI, JetBrains Mono for numbers/countdowns. Motion via framer-motion,
respect `prefers-reduced-motion`. 3D must lazy-load and degrade to a 2D gradient if WebGL is unavailable.

## Definition of done (every agent)
- Code type-checks (`npx tsc --noEmit`) / imports cleanly (`python -c "import app.main"`).
- Tests for your area pass (`pytest -q` / `npm run test` if present).
- `docs/progress/<agent>.md` updated: done, not done, how to run, deps added, requests.
