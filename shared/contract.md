# OppRadar API + Data Contract (v1)

> Owner: Phase 0 (foundation). **Read-only** for all parallel agents.
> Need a change? Write it under "Requests" in your `docs/progress/<agent>.md`.
> Mirrors: `backend/app/schemas.py` (pydantic) and `frontend/src/api/types.ts` (TypeScript).

## 0. Conventions

- All bodies are JSON (`Content-Type: application/json`) unless stated otherwise. All paths are prefixed with `/api`.
- Field names are `snake_case` on the wire and in TypeScript.
- **Datetimes** are ISO 8601 strings in UTC with a `Z` suffix and no fractional seconds,
  e.g. `"2026-12-20T18:29:59Z"`. Naive datetimes inside the backend are treated as UTC.
- **Nullable** fields (`T | null`) are always present in responses with `null`, never omitted.
- Lists are never `null`; they are `[]` when empty.
- Country codes are ISO 3166-1 alpha-2 upper case (`"IN"`, `"US"`), plus the special value `"GLOBAL"`.
- Tags are lower-case, normalized skill/keyword strings (`"python"`, `"react"`, `"machine-learning"`).

### Error format
Every non-2xx response has the body:
```json
{ "detail": "Opportunity not found" }
```
`detail` is **always a string**. Request validation errors (FastAPI's 422) are flattened to a single string,
e.g. `{"detail": "query.limit: Input should be less than or equal to 200"}`.

| status | when |
|---|---|
| 400 | semantically bad input (e.g. uploaded file is not a PDF) |
| 404 | unknown id / run_id |
| 409 | refresh already running (POST /refresh) |
| 413 | resume upload > 10 MB |
| 422 | validation error (wrong type, out-of-range value, bad enum) |
| 500 | unexpected server error |

## 1. Enums

| enum | values |
|---|---|
| `OppType` | `"hackathon"` \| `"internship"` \| `"job"` \| `"event"` |
| `DeadlineSource` | `"explicit"` \| `"inferred"` \| `"none"` |
| `Status` | `"new"` \| `"saved"` \| `"applied"` \| `"oa"` \| `"interview"` \| `"offer"` \| `"rejected"` \| `"hidden"` |
| `SortKey` | `"score"` \| `"deadline"` \| `"posted"` |
| `RunStatus` | `"queued"` \| `"running"` \| `"done"` \| `"failed"` |
| `SourceRunStatus` | `"pending"` \| `"running"` \| `"ok"` \| `"error"` \| `"skipped"` |

Rules:
- `deadline_source = "none"` ⇔ `deadline = null` (rolling / unknown).
- `deadline_source = "inferred"`: deadline derived heuristically (e.g. hackathon start date, "apply by end of month").
- `Status = "new"` is the default for every opportunity without a stored state.

## 2. Types

### Contact
```jsonc
{
  "email": "string | null",     // e.g. "careers@nimbuslabs.example"
  "website": "string | null",   // org / event site (NOT the apply link)
  "linkedin": "string | null",  // URL of company or person page, only if present in the source
  "person": "string | null"     // named contact, e.g. "Priya Raman (Recruiter)"
}
```

### Opportunity
| field | type | nullable | notes |
|---|---|---|---|
| `id` | string | no | `sha1(canonical_url)` hex (40 chars). Canonical URL = lower-cased scheme+host, tracking params (`utm_*`, `ref`, `source`, `gh_src`, `lever-source`, `fbclid`, `gclid`) stripped, trailing `/` stripped, fragment removed |
| `source` | string | no | collector key, e.g. `"greenhouse"`, `"devpost"` |
| `type` | OppType | no | |
| `title` | string | no | |
| `org` | string | no | |
| `org_logo` | string | yes | absolute URL |
| `url` | string | no | **direct application / registration link** |
| `contact` | Contact | yes | `null` when nothing was extracted |
| `description` | string | no | plain text, ≤ 4000 chars (may be `""`) |
| `location` | string | yes | human readable, e.g. `"Bengaluru, India"`, `"Remote"` |
| `is_remote` | boolean | no | |
| `countries` | string[] | no | ISO codes or `["GLOBAL"]`; `[]` if unknown |
| `compensation` | string | yes | display text: `"₹40,000/month"`, `"$8,000 prize pool"` |
| `tags` | string[] | no | normalized skills/keywords |
| `posted_at` | datetime | yes | |
| `deadline` | datetime | yes | registration / application close; `null` = rolling |
| `deadline_source` | DeadlineSource | no | |
| `starts_at` | datetime | yes | events + hackathons |
| `ends_at` | datetime | yes | events + hackathons |
| `eligibility` | string | yes | e.g. `"Students only · India · teams of 2-4"` |
| `fetched_at` | datetime | no | |

### Match
| field | type | nullable | notes |
|---|---|---|---|
| `score` | integer | no | 0–100 |
| `reasons` | string[] | no | max 4, human readable, e.g. `"Matches your Python, PyTorch"` |
| `missing_skills` | string[] | no | max 5 |
| `llm_summary` | string | yes | only when an LLM is configured |

### UserState
| field | type | nullable | notes |
|---|---|---|---|
| `status` | Status | no | default `"new"` |
| `notes` | string | no | default `""` |
| `updated_at` | datetime | yes | `null` if never changed by the user |

### OpportunityWithMatch
All `Opportunity` fields **flattened at top level**, plus:
```jsonc
{ ...Opportunity, "match": Match, "state": UserState }
```

### Preferences
| field | type | notes |
|---|---|---|
| `roles` | string[] | desired roles, e.g. `["ML engineer intern", "backend intern"]` |
| `types` | OppType[] | which types to show/boost; `[]` = all |
| `countries` | string[] | ISO codes the user can work/attend in, e.g. `["IN"]` |
| `locations` | string[] | preferred cities, e.g. `["Bengaluru", "Hyderabad"]` |
| `remote_ok` | boolean | remote roles acceptable |
| `remote_only` | boolean | only remote |
| `keywords` | string[] | boost terms |
| `exclude_keywords` | string[] | penalize/hide terms |
| `graduation_year` | integer \| null | |
| `min_stipend` | string \| null | free text, e.g. `"₹30,000/month"`; internships/jobs below it rank lower |
| `hackathon_mode` | `"online"` \| `"offline"` \| `"both"` | default `"both"` |

### Profile
| field | type | nullable | notes |
|---|---|---|---|
| `github_username` | string | yes | |
| `resume_filename` | string | yes | original upload name |
| `resume_uploaded_at` | datetime | yes | |
| `resume_text_preview` | string | yes | first ≤ 500 chars of extracted text |
| `skills` | string[] | no | normalized skills (resume ∪ GitHub ∪ manual) |
| `manual_skills` | string[] | no | the user-added subset of `skills` (edited with `PUT skills`) |
| `github_languages` | string[] | no | |
| `github_topics` | string[] | no | |
| `github` | `{languages: {name: string, weight: number}[]}` | yes | `null` until GitHub data exists. `name` = slug as in `github_languages`; `weight` = share (0–1) of the listed languages' code bytes, weights sum to ≈1, ordered desc |
| `preferences` | Preferences | no | |
| `updated_at` | datetime | yes | |

### Stats
```jsonc
{
  "total": 40,                       // excludes hidden
  "by_type":   { "hackathon": 12, "internship": 14, "job": 6, "event": 8 },   // all 4 keys always present
  "by_status": { "new": 30, "saved": 4, "applied": 2, "oa": 1, "interview": 1, "offer": 0, "rejected": 1, "hidden": 1 }, // all 8 keys always present
  "due_this_week": 7,                // deadline within next 7 days, not hidden, not expired
  "new_since_last_visit": 5,         // fetched_at > `since` query param (default: now - 24h)
  "last_refresh_at": "2026-12-09T06:00:00Z" // datetime | null
}
```

### SourceStatus
| field | type | nullable | notes |
|---|---|---|---|
| `key` | string | no | collector key |
| `name` | string | no | display name, e.g. `"Greenhouse boards"` |
| `type` | OppType \| `"mixed"` | no | |
| `enabled` | boolean | no | |
| `last_run` | datetime | yes | |
| `last_count` | integer | no | items returned by the last run (0 if never) |
| `last_error` | string | yes | `null` when the last run succeeded |
| `partial_errors` | `{[sub_source]: string}` | no | boards/endpoints that failed in the last run although the collector succeeded; `{}` if none |

### RefreshRun
```jsonc
{
  "run_id": "r_20261209_060000_ab12",
  "status": "running",                // RunStatus
  "started_at": "2026-12-09T06:00:00Z",
  "finished_at": null,                // datetime | null
  "per_source": {
    "devpost":    { "status": "ok",      "count": 42, "new": 3, "error": null },
    "greenhouse": { "status": "running", "count": 0,  "new": 0, "error": null },
    "unstop":     { "status": "error",   "count": 0,  "new": 0, "error": "HTTP 503 after 2 retries" }
  },
  "new_count": 3
}
```
`per_source[*]`: `{status: SourceRunStatus, count: int, new: int, error: string | null, partial_errors: {[sub_source]: string}}`.
`partial_errors` lists sub-sources (e.g. ATS board tokens) that failed while the collector as a whole succeeded (`{}` if none).

## 3. Endpoints

### GET /api/health
`200` → `{"status": "ok", "version": "0.1.0", "mock": true}`
(`mock` is `true` while the backend serves `shared/fixtures` instead of the DB.)

### GET /api/profile
`200` → `Profile`

### PUT /api/profile
Partial update. Omitted keys are unchanged. `preferences`, when present, is **merged** key by key.
```json
{ "github_username": "octo-dev", "skills": ["rust"], "preferences": { "remote_ok": true, "countries": ["IN"] } }
```
`skills`, when present, **replaces** the manual skill list (`manual_skills`); skills detected from the resume / GitHub are not
affected. Manual skills are used by scoring like any other skill.
`200` → `Profile` (updated). Changing the profile triggers rescoring (async; may lag a few seconds).

### POST /api/profile/resume
`multipart/form-data` with field **`file`** (a PDF, ≤ 10 MB).
`200` → `Profile` (with `resume_filename`, `resume_uploaded_at`, `resume_text_preview`, `skills` updated).
`400` `{"detail": "File must be a PDF"}` · `413` `{"detail": "File too large (max 10 MB)"}`

### GET /api/opportunities
Query params (all optional):

| param | type | default | semantics |
|---|---|---|---|
| `type` | csv of OppType | all | `type=hackathon,internship` |
| `q` | string | — | case-insensitive substring match on title, org, description, tags |
| `remote` | bool | — | `true` → only `is_remote`; `false` → only non-remote |
| `country` | string | — | item matches if `country ∈ countries` **or** `"GLOBAL" ∈ countries` **or** `is_remote` with `countries == []` |
| `min_score` | int 0–100 | 0 | `match.score >= min_score` |
| `status` | csv of Status | all except `hidden` | `hidden` items are only returned when `hidden` is listed explicitly |
| `due_within_days` | int ≥ 0 | — | `deadline != null` and `now <= deadline <= now + N days` |
| `include_expired` | bool | `false` | when false, items with `deadline < now` are excluded |
| `sort` | SortKey | `score` | `score` desc (tie: deadline asc) · `deadline` asc, nulls last · `posted` desc (`posted_at`, nulls last) |
| `limit` | int 1–200 | 50 | |
| `offset` | int ≥ 0 | 0 | |

`200` →
```jsonc
{ "items": [OpportunityWithMatch, ...], "total": 37 }   // total = count after filtering, before limit/offset
```
Example: `GET /api/opportunities?type=internship&country=IN&sort=deadline&limit=2`
```json
{
  "items": [
    {
      "id": "5b0b7c0f3a9e4d2c8f1e6a7b9c0d1e2f3a4b5c6d",
      "source": "greenhouse",
      "type": "internship",
      "title": "Machine Learning Intern (Summer 2027)",
      "org": "Nimbus Labs (Fake Co)",
      "org_logo": null,
      "url": "https://boards.example.com/nimbuslabs/jobs/1001",
      "contact": { "email": "campus@nimbuslabs.example", "website": "https://nimbuslabs.example", "linkedin": null, "person": null },
      "description": "Work with the applied ML team on ranking models...",
      "location": "Bengaluru, India",
      "is_remote": false,
      "countries": ["IN"],
      "compensation": "₹60,000/month",
      "tags": ["python", "pytorch", "machine-learning"],
      "posted_at": "2026-12-01T00:00:00Z",
      "deadline": "2026-12-13T18:29:59Z",
      "deadline_source": "explicit",
      "starts_at": null,
      "ends_at": null,
      "eligibility": "Students graduating 2027-2028",
      "fetched_at": "2026-12-09T06:00:00Z",
      "match": { "score": 88, "reasons": ["Matches your Python, PyTorch", "Open to India", "Closes in 4 days"], "missing_skills": ["kubernetes"], "llm_summary": null },
      "state": { "status": "saved", "notes": "Ask Ravi for referral", "updated_at": "2026-12-08T10:00:00Z" }
    }
  ],
  "total": 9
}
```

### GET /api/opportunities/{id}
`200` → `OpportunityWithMatch` · `404` `{"detail": "Opportunity not found"}`

### PATCH /api/opportunities/{id}/state
```json
{ "status": "applied", "notes": "Applied via referral" }
```
Both keys optional; omitted keys unchanged. `updated_at` is set to now.
`200` → `OpportunityWithMatch` (full, updated) · `404` · `422` (bad status)

### POST /api/refresh
Body optional: `{"sources": ["devpost", "greenhouse"]}` (omit/`null` = all enabled sources).
`202` → `{"run_id": "r_20261209_060000_ab12"}` · `409` `{"detail": "A refresh is already running", "run_id": "r_…"}` (`run_id` = the run in progress, so clients can attach to it)

### GET /api/refresh/{run_id}
`200` → `RefreshRun` · `404` `{"detail": "Refresh run not found"}`
Clients poll every ~1.5 s until `status ∈ {"done","failed"}`.

### GET /api/stats
Query: `since` (datetime, optional; default now − 24h) — the client stores its last visit time.
`200` → `Stats`

### GET /api/sources
`200` → `{"items": [SourceStatus, ...]}`
```json
{ "items": [ { "key": "devpost", "name": "Devpost", "type": "hackathon", "enabled": true, "last_run": "2026-12-09T06:00:00Z", "last_count": 42, "last_error": null } ] }
```

### GET /api/export/calendar.ics
`200`, `Content-Type: text/calendar; charset=utf-8`, `Content-Disposition: attachment; filename="oppradar.ics"`.
One all-day-less `VEVENT` per opportunity with `state.status ∈ {saved, applied, oa, interview}` and `deadline != null`:
`UID:<id>@oppradar`, `DTSTART`/`DTEND` = deadline (UTC, `YYYYMMDDTHHMMSSZ`), `SUMMARY:[<type>] <title> — <org> (deadline)`,
`URL:<url>`, `DESCRIPTION:` score + reasons. Plus a `VALARM` 1 day before.

## 4. Fixtures

- `shared/fixtures/opportunities.json`:
  `{"anchor": "<datetime>", "items": OpportunityWithMatch[]}` — 40 clearly fake items (org names end in "(Fake Co)" / `.example` domains).
  **Mock layers rebase every datetime by `floor_days(now − anchor)`** so deadlines stay in the future relative to today.
  `backend/app/seed.py` (fixture mode) and `frontend/src/api/mocks.ts` implement this.
- `shared/fixtures/profile.json`: a `Profile`.
