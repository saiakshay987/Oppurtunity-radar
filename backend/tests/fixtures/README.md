# Recorded source payloads (offline collector tests)

Real responses recorded on **2026-12-09** from the live endpoints, trimmed to a handful of items so the repo stays small.
Items are untouched except where noted. Tests never touch the network: `test_collectors_normalize.py` feeds these into
each collector's `normalize()`, `test_collectors_fetch.py` serves them through `httpx.MockTransport`.

| file | source request | trimming |
|---|---|---|
| `greenhouse.json` | `GET https://boards-api.greenhouse.io/v1/boards/{groww,druva,databricks,stripe}/jobs?content=true` | `{token: payload}`; 1-2 postings per board (an internship, an India role, a remote role, on-site/sales roles that must be filtered out) |
| `lever.json` | `GET https://api.lever.co/v0/postings/{cred,meesho,hevodata}?mode=json` | `{token: [postings]}`; an intern/trainee, accepted and filtered-out postings |
| `ashby.json` | `GET https://api.ashbyhq.com/posting-api/job-board/{ramp,sarvam}?includeCompensation=true` | `{token: payload}`; intern (with compensation), India on-site, and a hybrid role that must be filtered out |
| `simplify.json` | `GET https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/.github/scripts/listings.json` | 11 of 17 920 rows: active, inactive, Hardware, past-term, multi-location, sponsorship-restricted |
| `hn_search.json` | `GET https://hn.algolia.com/api/v1/search_by_date?query="Ask HN: Who is hiring"&tags=story,author_whoishiring` | first 3 hits |
| `hn_item.json` | `GET https://hn.algolia.com/api/v1/items/50716606` | 8 of 193 top-level comments (nested `children` removed) |
| `devpost.json` | `GET https://devpost.com/api/hackathons?status[]=open&status[]=upcoming&page=1` | full page 1 (9 hackathons) |
| `mlh_season.html` | `GET https://www.mlh.com/seasons/2027/events` (+ one Digital event from `/seasons/2026/events`) | the real `<a itemtype="schema.org/Event">` card markup for 7 events inside a minimal page |
| `unstop_hackathons.json`, `unstop_internships.json` | `GET https://unstop.com/api/public/opportunity/search-result?opportunity={hackathons,internships}&oppstatus=open&per_page=15` | first 4 / 5 items |
| `devfolio_open.json`, `devfolio_upcoming.json` | `GET https://api.devfolio.co/api/hackathons?filter={application_open,upcoming}&page=1&limit=20` | first 5 items each |
| `luma_city.html`, `luma_calendar.html`, `luma_category.html` | `GET https://luma.com/bengaluru`, `/deepmind`, `/ai` | the `__NEXT_DATA__` JSON with the event / calendar lists cut to a few entries |

Privacy: free-mail addresses and named individuals' emails that appeared in organizer contact fields were replaced with
`organizerN@example.com` / `recruiterN@example.com`. Role addresses (`careers@`, `info@`, ...) are left as recorded.

To refresh a fixture, re-request the URL above, trim the same way, and re-run `pytest -q tests/test_collectors*.py`;
assertions that pin specific titles/dates will need updating because live data changes.
