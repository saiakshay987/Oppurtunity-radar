# Agent A — Collectors

Last updated: 2026-12-09. Owner of `backend/app/collectors/**`, `backend/data/companies.yaml`,
`backend/tests/test_collectors*.py`, `backend/tests/fixtures/**`. No git commands were run.

## Result: all 10 sources enabled and returning valid Opportunities live

Final live run (cache bypassed, all collectors concurrently, every item checked against the contract invariants):

| source | enabled | live count | notes |
|---|---|---|---|
| greenhouse | yes | 986 (911 job · 75 internship) | 38 boards in `companies.yaml`. `?content=true` returns **HTML-escaped HTML** (unescaped, then stripped). Jobs pass the relevance filter (see Decisions); `application_deadline` is honoured when a board sets it (none did today). ~45 s wall (1 req/s/host, payloads up to 10 MB). |
| lever | yes | 161 (145 · 16) | 8 boards, almost all Indian companies (CRED, Meesho, Paytm, Hevo, Zeta, Pocket FM, Dozee, Zomato/Eternal). Uses `salaryRange`, `workplaceType`, `categories.commitment` when present. |
| ashby | yes | 527 (504 · 23) | 36 boards. `employmentType: Intern` and `compensation` summary mapped. **Gotcha:** Ashby's `isRemote` is `true` for Hybrid postings too, so `workplaceType` is used instead (1,594 → 527 after fixing + filtering). |
| simplify | yes | 3,551 internships | Current repo is `SimplifyJobs/Summer2027-Internships`, branch `dev`, file `.github/scripts/listings.json` (13 MB; 5,045 `active` rows of 17,920). Repo name changes yearly, so the collector tries next season's repo first and falls back. Dropped: inactive, `Hardware` category, and listings whose every term already started (e.g. Summer/Fall 2026). Mostly US (IN=3). No deadlines (rolling). |
| hn_hiring | yes | 116 (110 · 6) | Latest "Ask HN: Who is hiring? (December 2026)" via Algolia (`search_by_date` → `items/{id}`; 193 top-level comments, 116 mention REMOTE/INTERN). Org = text before first `\|`; apply link = first job-looking link in the post, else the HN permalink. Emails/LinkedIn/site extracted. |
| devpost | yes | 154 hackathons | `GET /api/hackathons?status[]=open&status[]=upcoming&page=N`, 9 per page (18 requests). 101 online (→ `GLOBAL`). Deadline = end of "submission period" (explicit). Prize "$0" → no compensation. |
| mlh | yes | 24 hackathons | HTML parse of `https://www.mlh.com/seasons/2027/events` (mlh.io redirects there) using the page's `schema.org/Event` microdata. robots.txt checked (allows `/`). No registration deadline is published → deadline = event start (`inferred`). The 2026 season page is entirely in the past, so only the current season is parsed. |
| unstop | yes | 290 (207 hackathons · 83 internships) | `GET /api/public/opportunity/search-result?opportunity=hackathons\|internships&oppstatus=open&per_page=50`. robots.txt: `Disallow: /api/*` **but** `Allow: /api/public/*`; only `/api/public/` is ever requested, verified with the wildcard-aware robots parser on every run. Registration end = explicit deadline. Internships are mostly sales/marketing, so only technical-looking ones are kept (title-first filter). 1,000s more exist; capped at 6 pages × 50 per feed. |
| devfolio | yes | 29 hackathons | `GET https://api.devfolio.co/api/hackathons?filter=application_open\|upcoming` works **without auth** (the 422 error message lists valid filters). 20 in India. Apply link = `https://{subdomain}.devfolio.co/`. Registration end (`reg_ends_at`) = explicit deadline. Organizer name parsed from the description ("organised by …"), else "Devfolio". |
| luma | yes | 40 events | Embedded `__NEXT_DATA__` JSON. City pages: **Bengaluru (20), Mumbai (8), New Delhi (8)**; calendars found via the `ai` / `tech` category pages add online/India events (4 today). **Chennai and Hyderabad are not Luma "places"**: `luma.com/chennai` and `/hyderabad` return the generic discover page with no events, so they are tried (cheap) and skipped; they start working automatically if Luma adds them. No deadline is published → event start used as `inferred` deadline. |

Total 5,878 items, 5,852 unique ids; 26 ids appear in two sources (e.g. Simplify and Greenhouse linking the same apply URL) → the pipeline's `dedupe()` should merge them.

## Not done / limitations
- Indian-startup coverage on ATS boards is limited by who actually uses Greenhouse/Lever/Ashby: of ~400 candidate tokens tried, 82 were alive. Many big Indian startups (Swiggy, PhonePe, Zepto, …) use their own ATS and have no public board.
- Luma city pages only expose the first 20 events (what the page embeds); no pagination.
- Devpost/Devfolio/Unstop list responses carry no organizer eligibility text beyond what is mapped to `eligibility`; Devpost has no per-country restriction in the list API.
- `x`/LinkedIn email-alert ingestion (stretch goal in CLAUDE.md) not attempted.

## How to run (PowerShell, from `backend\`)
```
.venv\Scripts\python.exe -m app.collectors.run_one --list
.venv\Scripts\python.exe -m app.collectors.run_one devpost            # counts + 3 samples; --samples N, --no-cache
.venv\Scripts\python.exe -m pytest -q tests/test_collectors_extract.py tests/test_collectors_normalize.py tests/test_collectors_fetch.py
.venv\Scripts\python.exe -m app.collectors.verify_companies --recheck   # which board tokens in companies.yaml died?
.venv\Scripts\python.exe -m app.collectors.verify_companies --candidates my.txt --out data\companies.yaml   # lines "Name|token"
```
Tests: 121 collector tests (extract helpers, robots parser, every collector's `normalize()` against recorded real payloads,
every `fetch()` flow via `httpx.MockTransport`, partial/total failure, registry). Full suite: `pytest -q` → all pass.
`python -c "import app.main"` OK.

## Files
`app/collectors/`: `base.py` (foundation; one change, below), `registry.py`, `extract.py`, `robots.py`, `jobs_common.py`,
`greenhouse.py lever.py ashby.py simplify.py hn_hiring.py devpost.py mlh.py unstop.py devfolio.py luma.py`,
`run_one.py`, `verify_companies.py`. Fixtures + provenance: `backend/tests/fixtures/README.md`.

## Deps added
None. Everything used (httpx, selectolax, dateparser, PyYAML, pytest-asyncio) was already in `requirements.txt`.

## Decisions
- **companies.yaml** uses a flat `companies:` list of `{name, board, token, jobs, logo?}` (`jobs` = postings when verified).
  The loader also accepts the grouped `greenhouse:/lever:/ashby:` form the foundation stub used. Tokens that returned 200 but
  belong to a *different* company (Navi, Slice, Neon, Scaler, Remote.com…) were removed on purpose. No logos are set (no
  reliable public source); add `logo:` by hand if wanted.
- **Relevance filter for ATS postings** (`jobs_common.keep_job`): internships/trainees are always kept; other roles only when
  the title looks technical/product *and* the role is remote, India-based or location-agnostic. Without it 82 boards yield
  ~15k mostly on-site foreign sales/finance roles. Constants are at the top of `jobs_common.py`.
- **internship vs job**: title (or structured employment type) containing intern/internship/trainee ⇒ `internship`; a
  description only counts with unambiguous phrasing ("this internship", "internship program"), so "mentor interns" in a
  senior posting stays a job. `\bintern\b` never matches "Internal"/"International".
- **Deadlines**: `explicit` only when the source states one (Devpost, Devfolio, Unstop, Greenhouse `application_deadline`);
  `inferred` for prose ("apply by …", "registrations close …", "end of this month") via `find_deadline`, and for MLH/Luma
  where the event start is used. `deadline_source == none` ⇔ `deadline is None` is enforced in `build_opportunity`.
- **Tags** come from Agent B's `data/skills.yaml` (honours `aliases`, `cs`, `ambiguous`; skips `category: soft` such as
  "communication"), falling back to a built-in list if the file is empty/missing. So "go to market" is not tagged Go.
- **Countries**: heuristic `detect_countries` (India/US cities & states, ~60 countries, `GLOBAL` for worldwide/anywhere).
  Unknown ⇒ `[]` (never guessed). Unstop defaults to `["IN"]` (India-centric platform); online Devpost/Devfolio ⇒ `["GLOBAL"]`.
- **Luma calendar pages**: only online events or events in India are kept (calendars are global, in-person events abroad
  are not actionable). City pages keep everything.
- **`base.py` change** (inside my folder, foundation-owned file): `PoliteClient.allowed()` now uses the new wildcard-aware
  `robots.py` (`*`, `$`, longest-match, Allow beats Disallow on ties) instead of `urllib.robotparser`, which treats `*`
  literally and mis-evaluates rules like Unstop's. Behaviour for plain rules is unchanged (`tests/test_polite_client.py` passes).
- **selectolax 1.0.2** removed the Modest backend: `from selectolax.parser import HTMLParser` now raises `ImportError`.
  All collectors use `selectolax.lexbor.LexborHTMLParser`.
- Time-dependent collectors (simplify, mlh, luma) read the clock via an overridable `_utcnow()` so tests are date-independent.
- Fixtures are real payloads trimmed to a few items; free-mail and named-person email addresses in them were redacted.

## Requests (for the pipeline owner / others; nothing blocks me)
1. **One shared `PoliteClient` per refresh run.** The "≤ 1 req/s per host" guarantee is enforced inside a client instance;
   the pipeline's `collect_all` should create a single client and pass it to every collector (they already run fine
   concurrently: different hosts proceed in parallel, a full run took ~48 s with a cold cache).
2. **Cross-source dedupe** in `pipeline.dedupe`: ids are `sha1(canonical_url)`, so identical apply URLs collapse already, but
   the same posting can arrive with different URLs (e.g. Greenhouse board URL vs company-site `?gh_jid=` URL via Simplify).
   26 id collisions were observed between sources in the live run.
3. **Per-board failures**: `ATSCollector.last_errors` (`{token: "ErrorType: msg"}`) holds boards that failed while the
   collector as a whole succeeded; surface it in `SourceRunResult.error`/logs if wanted. A collector only reports an error
   if *every* board (or the only endpoint) failed.
4. **Expired items**: collectors do not drop items whose deadline already passed (except past events / past Simplify terms);
   API-side `include_expired=false` handles it. Devfolio/Devpost can return items closing today.
5. **Optional**: run `python -m app.collectors.verify_companies --recheck` monthly (board tokens die when companies switch ATS).
6. If Agent B imports selectolax anywhere, use `selectolax.lexbor` (see Decisions).
