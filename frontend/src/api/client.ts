import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Health,
  OpportunityList,
  OpportunityQuery,
  OpportunityWithMatch,
  Profile,
  ProfileUpdate,
  RefreshRun,
  RefreshStarted,
  SourceList,
  StateUpdate,
  Stats,
} from "./types";

export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS === "true";
const BASE = "/api";

export class ApiError extends Error {
  constructor(
    public status: number,
    public detail: string,
  ) {
    super(detail);
    this.name = "ApiError";
  }
}

type Method = "GET" | "POST" | "PUT" | "PATCH";

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  if (USE_MOCKS) {
    const { mockRequest } = await import("./mocks");
    return mockRequest<T>(method, path, body);
  }
  const isForm = body instanceof FormData;
  const res = await fetch(BASE + path, {
    method,
    headers: body !== undefined && !isForm ? { "Content-Type": "application/json" } : undefined,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const j = (await res.json()) as { detail?: unknown };
      if (typeof j.detail === "string") detail = j.detail;
    } catch {
      /* non-JSON error */
    }
    throw new ApiError(res.status, detail);
  }
  return (await res.json()) as T;
}

export function toQueryString(q: OpportunityQuery): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) {
      if (v.length) p.set(k, v.join(","));
    } else p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

// ---- plain API functions
export const api = {
  health: () => request<Health>("GET", "/health"),
  opportunities: (q: OpportunityQuery = {}) => request<OpportunityList>("GET", `/opportunities${toQueryString(q)}`),
  opportunity: (id: string) => request<OpportunityWithMatch>("GET", `/opportunities/${encodeURIComponent(id)}`),
  updateState: (id: string, body: StateUpdate) =>
    request<OpportunityWithMatch>("PATCH", `/opportunities/${encodeURIComponent(id)}/state`, body),
  profile: () => request<Profile>("GET", "/profile"),
  updateProfile: (body: ProfileUpdate) => request<Profile>("PUT", "/profile", body),
  uploadResume: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<Profile>("POST", "/profile/resume", fd);
  },
  stats: (since?: string) => request<Stats>("GET", `/stats${since ? `?since=${encodeURIComponent(since)}` : ""}`),
  sources: () => request<SourceList>("GET", "/sources"),
  startRefresh: (sources?: string[]) => request<RefreshStarted>("POST", "/refresh", sources ? { sources } : {}),
  refreshRun: (runId: string) => request<RefreshRun>("GET", `/refresh/${encodeURIComponent(runId)}`),
  calendarUrl: () => `${BASE}/export/calendar.ics`,
};

// ---- query keys
export const qk = {
  opportunities: (q: OpportunityQuery) => ["opportunities", q] as const,
  opportunitiesAll: ["opportunities"] as const,
  opportunity: (id: string) => ["opportunity", id] as const,
  profile: ["profile"] as const,
  stats: (since?: string) => ["stats", since ?? null] as const,
  statsAll: ["stats"] as const,
  sources: ["sources"] as const,
  refreshRun: (id: string) => ["refresh", id] as const,
};

// ---- hooks
export function useOpportunities(q: OpportunityQuery = {}) {
  return useQuery({ queryKey: qk.opportunities(q), queryFn: () => api.opportunities(q), placeholderData: keepPreviousData });
}

export function useOpportunity(id: string | undefined) {
  return useQuery({ queryKey: qk.opportunity(id ?? ""), queryFn: () => api.opportunity(id as string), enabled: !!id });
}

/** PATCH state with optimistic update of every cached opportunity list + detail. */
export function useUpdateState() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: StateUpdate & { id: string }) => api.updateState(id, body),
    onMutate: async ({ id, ...body }) => {
      await qc.cancelQueries({ queryKey: qk.opportunitiesAll });
      const snapshots = qc.getQueriesData<OpportunityList>({ queryKey: qk.opportunitiesAll });
      const patch = (o: OpportunityWithMatch): OpportunityWithMatch =>
        o.id === id ? { ...o, state: { ...o.state, ...body, updated_at: new Date().toISOString() } } : o;
      for (const [key, data] of snapshots) {
        if (data) qc.setQueryData<OpportunityList>(key, { ...data, items: data.items.map(patch) });
      }
      return { snapshots };
    },
    onError: (_e, _v, ctx) => {
      ctx?.snapshots.forEach(([key, data]) => qc.setQueryData(key, data));
    },
    onSuccess: (updated) => {
      qc.setQueryData(qk.opportunity(updated.id), updated);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk.opportunitiesAll });
      void qc.invalidateQueries({ queryKey: qk.statsAll });
    },
  });
}

export function useProfile() {
  return useQuery({ queryKey: qk.profile, queryFn: api.profile });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.updateProfile,
    onSuccess: (p) => {
      qc.setQueryData(qk.profile, p);
      void qc.invalidateQueries({ queryKey: qk.opportunitiesAll }); // scores change
    },
  });
}

export function useUploadResume() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.uploadResume,
    onSuccess: (p) => {
      qc.setQueryData(qk.profile, p);
      void qc.invalidateQueries({ queryKey: qk.opportunitiesAll });
    },
  });
}

export function useStats(since?: string) {
  return useQuery({ queryKey: qk.stats(since), queryFn: () => api.stats(since) });
}

export function useSources() {
  return useQuery({ queryKey: qk.sources, queryFn: api.sources });
}

/** Start a refresh. Returns {run_id}; pair with useRefreshRun(run_id) to poll progress. */
export function useRefresh() {
  return useMutation({ mutationFn: (sources?: string[]) => api.startRefresh(sources) });
}

/** Polls GET /refresh/{run_id} every 1.5 s until done/failed, then invalidates data queries. */
export function useRefreshRun(runId: string | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.refreshRun(runId ?? ""),
    enabled: !!runId,
    queryFn: async () => {
      const run = await api.refreshRun(runId as string);
      if (run.status === "done" || run.status === "failed") {
        void qc.invalidateQueries({ queryKey: qk.opportunitiesAll });
        void qc.invalidateQueries({ queryKey: qk.statsAll });
        void qc.invalidateQueries({ queryKey: qk.sources });
      }
      return run;
    },
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      return s === "done" || s === "failed" ? false : 1500;
    },
  });
}
