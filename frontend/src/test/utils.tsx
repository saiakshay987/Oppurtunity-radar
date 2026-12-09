// Test helpers for component tests: an opportunity builder, a tiny in-memory fake of the backend
// (stubbed `fetch`, so the real api/client.ts code — query strings, optimistic updates — is exercised),
// and a render() that wraps the UI in the app's providers.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "sonner";
import { vi } from "vitest";
import type { OpportunityWithMatch, Status } from "@/api/types";

const DAY = 86_400_000;

/** ISO "...Z" string `days` from now (fractional days allowed). */
export function inDays(days: number): string {
  return new Date(Date.now() + days * DAY).toISOString().replace(/\.\d{3}Z$/, "Z");
}

let seq = 0;
export function makeOpp(over: Partial<OpportunityWithMatch> = {}): OpportunityWithMatch {
  seq += 1;
  const base: OpportunityWithMatch = {
    id: `opp-${seq}`,
    source: "greenhouse",
    type: "internship",
    title: `ML Intern ${seq}`,
    org: "Acme AI",
    org_logo: null,
    url: `https://boards.example.com/acme/jobs/${seq}`,
    contact: null,
    description: "Build models.",
    location: "Bengaluru, India",
    is_remote: false,
    countries: ["IN"],
    compensation: null,
    tags: ["python"],
    posted_at: inDays(-2),
    deadline: inDays(10),
    deadline_source: "explicit",
    starts_at: null,
    ends_at: null,
    eligibility: null,
    fetched_at: inDays(0),
    match: { score: 80, reasons: ["Matches your Python"], missing_skills: [], llm_summary: null },
    state: { status: "new", notes: "", updated_at: null },
  };
  return { ...base, ...over, match: { ...base.match, ...over.match }, state: { ...base.state, ...over.state } };
}

export interface FakeApi {
  /** Every request as `METHOD /api/path?query`. */
  calls: string[];
  /** Search params of the most recent GET /api/opportunities. */
  lastListParams: () => URLSearchParams;
  patches: { id: string; body: Record<string, unknown> }[];
  items: OpportunityWithMatch[];
  /** When set, every PATCH fails with this HTTP status and `{detail: "Server error"}`. */
  failPatches: number | null;
}

/** Stub global fetch with an in-memory backend over `items` (honours `status`, `type`, `limit`, `offset`). */
export function installFakeApi(items: OpportunityWithMatch[]): FakeApi {
  const fake: FakeApi = {
    calls: [],
    patches: [],
    items,
    failPatches: null,
    lastListParams: () => {
      const last = [...fake.calls].reverse().find((c) => c.startsWith("GET /api/opportunities?") || c === "GET /api/opportunities");
      return new URL(`http://x${(last ?? "GET /").slice(4)}`).searchParams;
    },
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      const method = (init?.method ?? "GET").toUpperCase();
      fake.calls.push(`${method} ${url.pathname}${url.search}`);

      const stateMatch = url.pathname.match(/^\/api\/opportunities\/([^/]+)\/state$/);
      if (method === "PATCH" && stateMatch) {
        const id = decodeURIComponent(stateMatch[1] as string);
        const body = JSON.parse(String(init?.body ?? "{}")) as { status?: Status; notes?: string };
        fake.patches.push({ id, body });
        if (fake.failPatches) return json({ detail: "Server error" }, fake.failPatches);
        const o = fake.items.find((i) => i.id === id);
        if (!o) return json({ detail: "Opportunity not found" }, 404);
        o.state = { ...o.state, ...body, updated_at: new Date().toISOString() };
        return json(o);
      }
      if (method === "GET" && url.pathname === "/api/opportunities") {
        const p = url.searchParams;
        const statuses = p.get("status")?.split(",");
        const types = p.get("type")?.split(",");
        let list = fake.items.filter((o) => (statuses ? statuses.includes(o.state.status) : o.state.status !== "hidden"));
        if (types) list = list.filter((o) => types.includes(o.type));
        const offset = Number(p.get("offset") ?? 0);
        const limit = Number(p.get("limit") ?? 50);
        return json({ items: list.slice(offset, offset + limit), total: list.length });
      }
      if (method === "GET" && url.pathname.startsWith("/api/opportunities/")) {
        const o = fake.items.find((i) => i.id === decodeURIComponent(url.pathname.split("/").pop() as string));
        return o ? json(o) : json({ detail: "Opportunity not found" }, 404);
      }
      if (url.pathname === "/api/stats") return json({});
      return json({ detail: "Not found" }, 404);
    }),
  );
  return fake;
}

/** Renders the current router location into the DOM so tests can assert URL state. */
function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="location">{loc.pathname + loc.search}</output>;
}

export function renderWithProviders(ui: ReactElement, { route = "/", path = "*" }: { route?: string; path?: string } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false }, mutations: { retry: false } },
  });
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route
            path={path}
            element={
              <>
                {ui}
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  );
  return { ...result, client };
}
