// In-browser mock backend used when VITE_USE_MOCKS=true (`npm run dev:mock`).
// Serves shared/fixtures, rebasing every datetime by floor_days(now - anchor) like the backend.
import fixtureOpps from "@shared/fixtures/opportunities.json";
import fixtureProfile from "@shared/fixtures/profile.json";
import type {
  OppType,
  OpportunityList,
  OpportunityWithMatch,
  Profile,
  ProfileUpdate,
  RefreshRun,
  SourceList,
  SourceStatus,
  StateUpdate,
  Stats,
  Status,
} from "./types";
import { OPP_TYPES, STATUSES } from "./types";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

const raw = fixtureOpps as unknown as { anchor: string; items: OpportunityWithMatch[] };
const deltaMs = Math.floor((Date.now() - Date.parse(raw.anchor)) / DAY) * DAY;
const shift = (s: string | null): string | null => (s ? iso(Date.parse(s) + deltaMs) : null);

let items: OpportunityWithMatch[] = raw.items.map((o) => ({
  ...o,
  posted_at: shift(o.posted_at),
  deadline: shift(o.deadline),
  starts_at: shift(o.starts_at),
  ends_at: shift(o.ends_at),
  fetched_at: shift(o.fetched_at) as string,
  state: { ...o.state, updated_at: shift(o.state.updated_at) },
}));

const rawProfile = fixtureProfile as unknown as Profile;
let profile: Profile = {
  ...rawProfile,
  resume_uploaded_at: shift(rawProfile.resume_uploaded_at),
  updated_at: shift(rawProfile.updated_at),
};
const runs = new Map<string, RefreshRun>();
let lastRefreshAt = iso(Date.now() - 2 * 3600_000);

class MockError extends Error {
  constructor(
    public status: number,
    public detail: string,
  ) {
    super(detail);
  }
}

const delay = (ms = 120) => new Promise((r) => setTimeout(r, ms));
const csv = <T extends string>(v: string | null): T[] | undefined => (v ? (v.split(",").filter(Boolean) as T[]) : undefined);

function listOpportunities(p: URLSearchParams): OpportunityList {
  const now = Date.now();
  const types = csv<OppType>(p.get("type"));
  const statuses = csv<Status>(p.get("status"));
  const q = p.get("q")?.toLowerCase().trim();
  const remote = p.get("remote");
  const country = p.get("country")?.toUpperCase();
  const minScore = Number(p.get("min_score") ?? 0);
  const due = p.get("due_within_days");
  const includeExpired = p.get("include_expired") === "true";
  const sort = p.get("sort") ?? "score";
  const limit = Math.min(200, Math.max(1, Number(p.get("limit") ?? 50)));
  const offset = Math.max(0, Number(p.get("offset") ?? 0));

  const out = items.filter((o) => {
    if (types && !types.includes(o.type)) return false;
    if (statuses ? !statuses.includes(o.state.status) : o.state.status === "hidden") return false;
    if (remote !== null && o.is_remote !== (remote === "true")) return false;
    if (country && !(o.countries.includes(country) || o.countries.includes("GLOBAL") || (o.is_remote && !o.countries.length)))
      return false;
    if (o.match.score < minScore) return false;
    const dl = o.deadline ? Date.parse(o.deadline) : null;
    if (!includeExpired && dl !== null && dl < now) return false;
    if (due !== null && (dl === null || dl < now || dl > now + Number(due) * DAY)) return false;
    if (q && ![o.title, o.org, o.description, o.tags.join(" ")].join(" ").toLowerCase().includes(q)) return false;
    return true;
  });
  const dlKey = (o: OpportunityWithMatch) => (o.deadline ? Date.parse(o.deadline) : Infinity);
  if (sort === "deadline") out.sort((a, b) => dlKey(a) - dlKey(b));
  else if (sort === "posted")
    out.sort((a, b) => (b.posted_at ? Date.parse(b.posted_at) : -Infinity) - (a.posted_at ? Date.parse(a.posted_at) : -Infinity));
  else out.sort((a, b) => b.match.score - a.match.score || dlKey(a) - dlKey(b));
  return { items: out.slice(offset, offset + limit), total: out.length };
}

function stats(p: URLSearchParams): Stats {
  const now = Date.now();
  const since = p.get("since") ? Date.parse(p.get("since") as string) : now - DAY;
  const by_type = Object.fromEntries(OPP_TYPES.map((t) => [t, 0])) as Record<OppType, number>;
  const by_status = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<Status, number>;
  let total = 0,
    due = 0,
    fresh = 0;
  for (const o of items) {
    by_status[o.state.status]++;
    if (o.state.status === "hidden") continue;
    total++;
    by_type[o.type]++;
    const dl = o.deadline ? Date.parse(o.deadline) : null;
    if (dl !== null && dl >= now && dl <= now + 7 * DAY) due++;
    if (Date.parse(o.fetched_at) > since) fresh++;
  }
  return { total, by_type, by_status, due_this_week: due, new_since_last_visit: fresh, last_refresh_at: lastRefreshAt };
}

function sources(): SourceList {
  const m = new Map<string, { n: number; types: Set<OppType> }>();
  for (const o of items) {
    const e = m.get(o.source) ?? { n: 0, types: new Set() };
    e.n++;
    e.types.add(o.type);
    m.set(o.source, e);
  }
  const list: SourceStatus[] = [...m.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, e]) => ({
      key,
      name: `${key[0]?.toUpperCase()}${key.slice(1)} (mock)`,
      type: e.types.size === 1 ? ([...e.types][0] as OppType) : "mixed",
      enabled: true,
      last_run: lastRefreshAt,
      last_count: e.n,
      last_error: null,
    }));
  return { items: list };
}

function getItem(id: string): OpportunityWithMatch {
  const o = items.find((x) => x.id === id);
  if (!o) throw new MockError(404, "Opportunity not found");
  return o;
}

export async function mockRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  await delay();
  const url = new URL(path, "http://mock");
  const p = url.searchParams;
  const seg = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const route = `${method} /${seg.join("/")}`;
  let result: unknown;

  try {
    if (route === "GET /health") result = { status: "ok", version: "0.1.0-mock", mock: true };
    else if (route === "GET /opportunities") result = listOpportunities(p);
    else if (method === "GET" && seg[0] === "opportunities" && seg.length === 2) result = getItem(seg[1] as string);
    else if (method === "PATCH" && seg[0] === "opportunities" && seg[2] === "state") {
      const cur = getItem(seg[1] as string);
      const upd = (body ?? {}) as StateUpdate;
      const next: OpportunityWithMatch = {
        ...cur,
        state: {
          status: upd.status ?? cur.state.status,
          notes: upd.notes ?? cur.state.notes,
          updated_at: iso(Date.now()),
        },
      };
      items = items.map((x) => (x.id === cur.id ? next : x));
      result = next;
    } else if (route === "GET /profile") result = profile;
    else if (route === "PUT /profile") {
      const upd = (body ?? {}) as ProfileUpdate;
      profile = {
        ...profile,
        ...(upd.github_username !== undefined ? { github_username: upd.github_username } : {}),
        preferences: { ...profile.preferences, ...(upd.preferences ?? {}) },
        updated_at: iso(Date.now()),
      };
      result = profile;
    } else if (route === "POST /profile/resume") {
      const f = body instanceof FormData ? body.get("file") : null;
      const name = f instanceof File ? f.name : "resume.pdf";
      if (!name.toLowerCase().endsWith(".pdf")) throw new MockError(400, "File must be a PDF");
      profile = { ...profile, resume_filename: name, resume_uploaded_at: iso(Date.now()), updated_at: iso(Date.now()) };
      result = profile;
    } else if (route === "GET /stats") result = stats(p);
    else if (route === "GET /sources") result = sources();
    else if (route === "POST /refresh") {
      const now = Date.now();
      const run_id = `r_mock_${now}`;
      const keys = ((body as { sources?: string[] } | undefined)?.sources ?? sources().items.map((s) => s.key));
      runs.set(run_id, {
        run_id,
        status: "running",
        started_at: iso(now),
        finished_at: null,
        per_source: Object.fromEntries(keys.map((k) => [k, { status: "running", count: 0, new: 0, error: null }])),
        new_count: 0,
      });
      // finish after ~3s so the UI can show progress
      setTimeout(() => {
        const r = runs.get(run_id);
        if (!r) return;
        lastRefreshAt = iso(Date.now());
        runs.set(run_id, {
          ...r,
          status: "done",
          finished_at: lastRefreshAt,
          per_source: Object.fromEntries(keys.map((k) => [k, { status: "ok", count: 0, new: 0, error: null }])),
        });
      }, 3000);
      result = { run_id };
    } else if (method === "GET" && seg[0] === "refresh" && seg.length === 2) {
      const r = runs.get(seg[1] as string);
      if (!r) throw new MockError(404, "Refresh run not found");
      result = r;
    } else throw new MockError(404, `Mock route not found: ${route}`);
  } catch (e) {
    if (e instanceof MockError) {
      const { ApiError } = await import("./client");
      throw new ApiError(e.status, e.detail);
    }
    throw e;
  }
  return structuredClone(result) as T;
}
