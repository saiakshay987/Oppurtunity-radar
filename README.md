# OppRadar — personal opportunity tracker

OppRadar collects **hackathons, internships, jobs and networking events** from public sources
(Devpost, MLH, Devfolio, Unstop, Luma, HN "Who is hiring", Simplify, and Greenhouse / Lever / Ashby company boards).
It ranks them against your resume, GitHub profile and preferences, and shows them as cards with deadline, apply link and contact,
plus a 3D "opportunity galaxy", a Kanban application tracker and a deadline timeline.

Single user, runs locally on Windows 11. No account and no cloud service needed.

| Part | Stack | URL |
|---|---|---|
| Backend | Python 3.11, FastAPI, SQLite (SQLModel), sentence-transformers (CPU) with a TF-IDF fallback | http://127.0.0.1:8000 (API docs at `/docs`) |
| Frontend | Vite, React 18, TypeScript, Tailwind, three.js | http://localhost:5173 (proxies `/api` to the backend) |

---

## 1. Prerequisites

- **Windows PowerShell 5.1** (built in) or PowerShell 7.
- **Python 3.11**, installed from python.org with the **`py` launcher**. Check with `py -0`: the list must contain `3.11`.
- **Node.js 20 or newer** with npm. Check with `node -v`.
- About 2 GB of free disk space (the CPU build of PyTorch is the biggest part) and an internet connection for the first setup.

## 2. Setup (once)

Run this from the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
```

It does the following:
1. creates `backend\.venv` with Python 3.11;
2. installs the **CPU** build of torch, then `backend\requirements.txt`;
3. copies `backend\.env.example` to `backend\.env` (only if `.env` does not exist yet);
4. runs `npm ci` in `frontend\`;
5. checks that the backend imports.

The script can be run again safely. It reuses the existing venv and never overwrites your `.env`.

## 3. Run

```powershell
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
```

This opens two PowerShell windows: the backend (uvicorn with `--reload`, port 8000) and the frontend (Vite, port 5173).
Open **http://localhost:5173**. To stop the app, close both windows (or press Ctrl+C in each).

First run:
1. Go to **Profile**. Upload your resume (PDF), enter your GitHub username, and set your preferences
   (roles, types, countries, remote, graduation year, keywords).
2. Click **Refresh** in the top bar. The first full refresh takes about 2–3 minutes: every source is polled at
   1 request per second per host, and the MiniLM model (~90 MB) is downloaded once.
3. Browse **Feed**, open a card for details, and save or apply. The **Tracker** (Kanban), **Timeline** and the
   **calendar export** (.ics with the deadlines of saved/applied items) all use those statuses.

After that, the backend refreshes in the background every `REFRESH_INTERVAL_HOURS` (default 6).

Other ways to run it:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -Mock       # frontend only, built-in mock data, no backend
powershell -ExecutionPolicy Bypass -File scripts\refresh.ps1         # trigger a refresh from the terminal and print per-source results
powershell -ExecutionPolicy Bypass -File scripts\refresh.ps1 -Sources devpost,greenhouse

# manual, without the scripts
cd backend;  .venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
cd frontend; npm run dev
```

### Tests

```powershell
cd backend;  .venv\Scripts\python.exe -m pytest -q          # offline: recorded payloads, temp DB, TF-IDF
cd frontend; npx tsc --noEmit; npm run test; npm run build
```

Frontend tests use Vitest + Testing Library (jsdom). They cover the opportunity card (deadline badge colours,
Contact and Apply links), the feed filters, and Kanban status changes.

## 4. Configuration (`backend\.env`)

Every setting is optional. `backend\.env.example` documents all of them.

| Variable | Default | Meaning |
|---|---|---|
| `USE_FIXTURES` | `false` | `true` serves the 40 mock opportunities from `shared/fixtures` (separate DB, re-seeded at each start, no scheduler) |
| `ENABLE_SCHEDULER` | `true` | background refresh every `REFRESH_INTERVAL_HOURS` |
| `REFRESH_INTERVAL_HOURS` | `6` | |
| `EMBEDDING_BACKEND` | `auto` | `auto` = MiniLM, falling back to TF-IDF if it cannot load; `tfidf` = never load torch |
| `GITHUB_TOKEN` | – | a token with no scopes raises the GitHub API limit from 60 to 5000 requests per hour |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | – | optional LLM re-ranking (see below) |
| `DATA_DIR` | `var` | SQLite DB, HTTP cache and uploaded resume (relative to `backend\`) |

Restart the backend after you edit `.env`.

## 5. Adding companies to `companies.yaml`

The Greenhouse, Lever and Ashby collectors poll the public job boards listed in `backend\data\companies.yaml`:

```yaml
companies:
  - {name: "Anthropic", board: greenhouse, token: anthropic}
  - {name: "Sarvam AI", board: ashby, token: sarvam}
  - {name: "Acme", board: lever, token: acme, logo: "https://acme.example/logo.png"}   # logo is optional
```

- `board` is `greenhouse`, `lever` or `ashby`. `token` is the company's slug in the board URL:
  - `boards.greenhouse.io/<token>` or `job-boards.greenhouse.io/<token>`
  - `jobs.lever.co/<token>`
  - `jobs.ashbyhq.com/<token>`
- `jobs:` in the existing entries is only a note (open postings when last verified). The collectors ignore it.
- Duplicate `(board, token)` pairs are ignored. A token that does not exist only produces a "board failed" note on the
  **Sources** page; it never breaks a refresh.

To check tokens before you add them, put one `Display Name|token` per line in a text file and let the verifier try
all three boards (it keeps the board with the most open postings and keeps existing logos):

```powershell
cd backend
.venv\Scripts\python.exe -m app.collectors.verify_companies --recheck          # which existing tokens are dead?
.venv\Scripts\python.exe -m app.collectors.verify_companies --candidates my-companies.txt --out data\my-companies.yaml
```

Review the generated file and copy the entries you want into `data\companies.yaml`. Writing straight to
`data\companies.yaml` replaces the whole list with the candidates. Then click **Refresh**, or run
`scripts\refresh.ps1 -Sources greenhouse,lever,ashby`.

## 6. Enabling the optional LLM

Without an LLM, scores and reasons come from rules plus embeddings. With one, the top 30 matches get an extra
adjustment and a one-line summary. Any **OpenAI-compatible** chat endpoint works. Add three lines to `backend\.env`:

```ini
# Groq
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_API_KEY=gsk_...
LLM_MODEL=llama-3.1-8b-instant

# Google Gemini (OpenAI-compatible endpoint)
# LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
# LLM_API_KEY=...
# LLM_MODEL=gemini-2.0-flash

# OpenRouter
# LLM_BASE_URL=https://openrouter.ai/api/v1
# LLM_API_KEY=sk-or-...
# LLM_MODEL=<any model id from openrouter.ai/models>

# Local Ollama (no key needed; run `ollama pull llama3.1` first)
# LLM_BASE_URL=http://localhost:11434/v1
# LLM_MODEL=llama3.1
```

Restart the backend. The LLM is used only when both `LLM_BASE_URL` and `LLM_MODEL` are set. It runs in the background
after scoring, so it never slows a request down, and failures are ignored.
Only your skills, roles, graduation year and countries are sent, never your resume text.
To turn it off, clear `LLM_BASE_URL`.

## 7. Troubleshooting

**"running scripts is disabled on this system" / "cannot be loaded because ... not digitally signed"**
This is the PowerShell execution policy. Either start the scripts as shown above
(`powershell -ExecutionPolicy Bypass -File scripts\setup.ps1`), which changes nothing permanently, or allow local scripts
for your user once:
```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```
If you downloaded the repository as a ZIP, Windows marks the files as coming from the internet, and `RemoteSigned`
still blocks them. Unblock them once: `Get-ChildItem -Recurse scripts | Unblock-File`.

**`py` is not recognised, or "No suitable Python runtime found"**
Install Python 3.11 from python.org with the "py launcher" option ticked, then check `py -0`. The venv must be 3.11:
`py -3.11 -m venv backend\.venv`.

**torch fails to install, or the backend logs "falling back to TF-IDF"**
- Install the CPU wheel by hand, *before* the requirements:
  ```powershell
  backend\.venv\Scripts\python.exe -m pip install torch --index-url https://download.pytorch.org/whl/cpu
  backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  ```
- Do not `pip install torch` without `--index-url`: that pulls the multi-GB CUDA build.
- "DLL load failed" when importing torch: install the latest Microsoft Visual C++ Redistributable (x64) and restart the terminal.
- If you cannot get torch working, set `EMBEDDING_BACKEND=tfidf` in `backend\.env`. The app runs without it, and
  matching uses TF-IDF similarity. The app never crashes because of ML dependencies; it only gets a bit less precise.
- On the first run the MiniLM model is downloaded from Hugging Face (~90 MB). Offline or behind a proxy, it falls back
  to TF-IDF until the download succeeds.

**Port already in use (8000 or 5173)**
`dev.ps1` fails if an old server is still running (Vite uses `strictPort`, so it will not silently move to another port).
Find the process and stop it:
```powershell
Get-NetTCPConnection -LocalPort 8000,5173 -State Listen | Select-Object LocalPort, OwningProcess
Stop-Process -Id <OwningProcess>
```
Usually it is a leftover "OppRadar backend" / "OppRadar frontend" window, so closing it is enough.
To run the backend on another port instead, start uvicorn with `--port 8001` and change the proxy target in
`frontend\vite.config.ts` to match.

**The page loads but every request fails with 500 or "proxy error"**
The backend is not running or crashed on start. Look at the "OppRadar backend" window. Check:
`backend\.venv\Scripts\python.exe -c "import app.main"` (run inside `backend\`).

**I only see 40 sample items**
`USE_FIXTURES=true` is set in `backend\.env`. Set it to `false` and restart the backend.

**A source shows an error on the Sources page**
A failing source never breaks a refresh; it just returns nothing this time. HTML sources respect robots.txt and can change
their markup, so occasional errors are expected. `cd backend; .venv\Scripts\python.exe -m app.collectors.run_one <source>`
runs one collector and prints what it got.

**Garbled characters (â€™ instead of ’) in notes or the resume preview**
Something read a file with the Windows default encoding (cp1252). The app always uses UTF-8. If you edit
`backend\.env` or `companies.yaml`, save them as UTF-8.

**Resetting all data**
Stop the backend, then delete `backend\var\oppradar.db`. The next start creates an empty DB.
`backend\var\cache` holds the 1-hour HTTP cache and can also be deleted.

## 8. Repository layout

```
backend/   FastAPI app (app/), collectors, matching, data/companies.yaml + skills.yaml, tests/
frontend/  Vite + React app (src/), component tests next to the components (*.test.tsx)
shared/    API contract (contract.md) and mock fixtures
scripts/   setup.ps1, dev.ps1, refresh.ps1
docs/      progress notes per work stream
```

Sources are collected only through public APIs, RSS feeds or polite HTML parsing (robots.txt respected,
≤ 1 request/s per host, User-Agent `OppRadar/1.0 (personal, non-commercial)`). LinkedIn and X/Twitter are never scraped.
