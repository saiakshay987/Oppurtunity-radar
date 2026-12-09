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

// Mock-mode stress test (not part of the contract): `?mockn=N` pads the dataset to N items by cloning the fixtures with new
// ids, spread-out deadlines (~15 % rolling) and scores, so the galaxy cap (top 250 + due this week, 300 max) can be checked.
const padTo = typeof location === "undefined" ? 0 : Number(new URLSearchParams(location.search).get("mockn")) || 0;
if (padTo > items.length) {
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  const base = items;
  const extra: OpportunityWithMatch[] = [];
  for (let k = 0; extra.length + base.length < padTo; k++) {
    const src = base[k % base.length]!;
    const days = rnd() < 0.15 ? null : -1 + rnd() * 120 * rnd() + rnd() * 20;
    extra.push({
      ...src,
      id: `${src.id}-x${k}`,
      title: `${src.title} #${k}`,
      deadline: days === null ? null : iso(Date.now() + days * DAY),
      match: { ...src.match, score: Math.round(10 + rnd() * 85) },
      state: { ...src.state, status: "new" },
    });
  }
  items = [...base, ...extra];
}

// the shared fixture predates min_stipend / hackathon_mode / manual_skills / github
const rawProfile = fixtureProfile as unknown as Omit<Profile, "manual_skills" | "github"> & Partial<Profile>;
let profile: Profile = {
  ...rawProfile,
  manual_skills: rawProfile.manual_skills ?? [],
  github: rawProfile.github ?? null,
  preferences: {
    ...rawProfile.preferences,
    min_stipend: rawProfile.preferences.min_stipend ?? null,
    hackathon_mode: rawProfile.preferences.hackathon_mode ?? "both",
  },
  resume_uploaded_at: shift(rawProfile.resume_uploaded_at),
  updated_at: shift(rawProfile.updated_at),
};
// Mock refresh runs are computed from elapsed time so the UI can show per-source progress.
const runs = new Map<string, { startedAt: number; keys: string[] }>();
const SOURCE_STEP_MS = 700;
const SOURCE_BASE_MS = 900;

function runSnapshot(run_id: string): RefreshRun {
  const r = runs.get(run_id) as { startedAt: number; keys: string[] };
  const elapsed = Date.now() - r.startedAt;
  let newCount = 0;
  const per_source: RefreshRun["per_source"] = {};
  r.keys.forEach((k, i) => {
    const doneAt = SOURCE_BASE_MS + i * SOURCE_STEP_MS;
    if (elapsed >= doneAt) {
      const n = i % 3 === 0 ? 1 : 0; // deterministic fake "new" counts (mock only)
      newCount += n;
      per_source[k] = { status: "ok", count: 0, new: n, error: null, partial_errors: {} };
    } else
      per_source[k] = {
        status: elapsed >= doneAt - SOURCE_STEP_MS ? "running" : "pending",
        count: 0,
        new: 0,
        error: null,
        partial_errors: {},
      };
  });
  const done = elapsed >= SOURCE_BASE_MS + r.keys.length * SOURCE_STEP_MS;
  if (done) lastRefreshAt = iso(r.startedAt + elapsed);
  return {
    run_id,
    status: done ? "done" : "running",
    started_at: iso(r.startedAt),
    finished_at: done ? iso(r.startedAt + SOURCE_BASE_MS + r.keys.length * SOURCE_STEP_MS) : null,
    per_source,
    new_count: newCount,
  };
}
let lastRefreshAt = iso(Date.now() - 2 * 3600_000);

class MockError extends Error {
  constructor(
    public status: number,
    public detail: string,
    public runId?: string,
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
      partial_errors: (key === "greenhouse" ? { "acme-co": "HTTPStatusError: HTTP 404" } : {}) as Record<string, string>, // demo of per-board failures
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
        ...(upd.skills !== undefined
          ? {
              manual_skills: upd.skills,
              skills: [...new Set([...profile.skills.filter((s) => !profile.manual_skills.includes(s)), ...upd.skills])].sort(),
            }
          : {}),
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
      const running = [...runs.keys()].find((id) => runSnapshot(id).status === "running");
      if (running) throw new MockError(409, "A refresh is already running", running);
      const now = Date.now();
      const run_id = `r_mock_${now}`;
      const keys = (body as { sources?: string[] } | undefined)?.sources ?? sources().items.map((s) => s.key);
      runs.set(run_id, { startedAt: now, keys });
      result = { run_id };
    } else if (method === "GET" && seg[0] === "refresh" && seg.length === 2) {
      if (!runs.has(seg[1] as string)) throw new MockError(404, "Refresh run not found");
      result = runSnapshot(seg[1] as string);
    } else throw new MockError(404, `Mock route not found: ${route}`);
  } catch (e) {
    if (e instanceof MockError) {
      const { ApiError } = await import("./client");
      throw new ApiError(e.status, e.detail, e.runId);
    }
    throw e;
  }
  return structuredClone(result) as T;
}
