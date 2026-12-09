import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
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
    public runId?: string,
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
    let runId: string | undefined;
    try {
      const j = (await res.json()) as { detail?: unknown; run_id?: unknown };
      if (typeof j.detail === "string") detail = j.detail;
      if (typeof j.run_id === "string") runId = j.run_id;
    } catch {
      /* non-JSON error */
    }
    throw new ApiError(res.status, detail, runId);
  }
  return (await res.json()) as T;
}

/** Resume upload with progress (fetch has no upload progress, so real mode uses XHR). */
function uploadResume(file: File, onProgress?: (pct: number) => void): Promise<Profile> {
  const fd = new FormData();
  fd.append("file", file);
  if (USE_MOCKS) {
    return new Promise<Profile>((resolve, reject) => {
      let pct = 0;
      const t = setInterval(() => {
        pct = Math.min(100, pct + 12 + Math.random() * 14);
        onProgress?.(Math.round(pct));
        if (pct >= 100) {
          clearInterval(t);
          request<Profile>("POST", "/profile/resume", fd).then(resolve, reject);
        }
      }, 90);
    });
  }
  return new Promise<Profile>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE}/profile/resume`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onerror = () => reject(new ApiError(0, "Network error - is the backend running?"));
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as Profile);
      else {
        const detail = (body as { detail?: unknown } | null)?.detail;
        reject(new ApiError(xhr.status, typeof detail === "string" ? detail : xhr.statusText));
      }
    };
    xhr.send(fd);
  });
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
  uploadResume: (file: File, onProgress?: (pct: number) => void) => uploadResume(file, onProgress),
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
export function useOpportunities(q: OpportunityQuery = {}, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.opportunities(q),
    queryFn: () => api.opportunities(q),
    placeholderData: keepPreviousData,
    enabled: opts.enabled ?? true,
  });
}

/** Anything that can sit in the "opportunities" cache namespace. */
type OppCache = OpportunityList | InfiniteData<OpportunityList> | undefined;

function patchCache(data: OppCache, patch: (o: OpportunityWithMatch) => OpportunityWithMatch): OppCache {
  if (!data) return data;
  if ("pages" in data) return { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map(patch) })) };
  return { ...data, items: data.items.map(patch) };
}

/** Look an opportunity up in any cached list so the drawer can open instantly. */
function findCached(qc: QueryClient, id: string): OpportunityWithMatch | undefined {
  for (const [, data] of qc.getQueriesData<OppCache>({ queryKey: qk.opportunitiesAll })) {
    if (!data) continue;
    const lists = "pages" in data ? data.pages : [data];
    for (const l of lists) {
      const hit = l.items.find((o) => o.id === id);
      if (hit) return hit;
    }
  }
  return undefined;
}

export function useOpportunity(id: string | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.opportunity(id ?? ""),
    queryFn: () => api.opportunity(id as string),
    enabled: !!id,
    placeholderData: () => (id ? findCached(qc, id) : undefined),
  });
}

/** Infinite-scroll list: pages of `pageSize`, offset-based. */
export function useInfiniteOpportunities(q: Omit<OpportunityQuery, "offset" | "limit">, pageSize = 24) {
  return useInfiniteQuery({
    queryKey: ["opportunities", "inf", q, pageSize] as const,
    queryFn: ({ pageParam }) => api.opportunities({ ...q, limit: pageSize, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
    placeholderData: keepPreviousData,
  });
}

/** PATCH state with optimistic update of every cached opportunity list (plain + infinite) and the detail. */
export function useUpdateState() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: StateUpdate & { id: string }) => api.updateState(id, body),
    onMutate: async ({ id, ...body }) => {
      await qc.cancelQueries({ queryKey: qk.opportunitiesAll });
      await qc.cancelQueries({ queryKey: qk.opportunity(id) });
      const snapshots = qc.getQueriesData<OppCache>({ queryKey: qk.opportunitiesAll });
      const detail = qc.getQueryData<OpportunityWithMatch>(qk.opportunity(id));
      const patch = (o: OpportunityWithMatch): OpportunityWithMatch =>
        o.id === id ? { ...o, state: { ...o.state, ...body, updated_at: new Date().toISOString() } } : o;
      for (const [key, data] of snapshots) if (data) qc.setQueryData<OppCache>(key, patchCache(data, patch));
      if (detail) qc.setQueryData(qk.opportunity(id), patch(detail));
      return { snapshots, detail, id };
    },
    onError: (_e, _v, ctx) => {
      if (!ctx) return;
      ctx.snapshots.forEach(([key, data]) => qc.setQueryData(key, data));
      if (ctx.detail) qc.setQueryData(qk.opportunity(ctx.id), ctx.detail);
    },
    onSuccess: (updated) => {
      qc.setQueryData(qk.opportunity(updated.id), updated);
    },
    onSettled: (_d, _e, vars, ctx) => {
      // Notes edits don't change any list ordering/filtering -> skip the refetch storm for them.
      if (vars.status === undefined && ctx) return;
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
    mutationFn: ({ file, onProgress }: { file: File; onProgress?: (pct: number) => void }) =>
      api.uploadResume(file, onProgress),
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
