import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import type { OppType, OpportunityQuery, SortKey, Status } from "@/api/types";
import { OPP_TYPES, SORT_KEYS, STATUSES } from "@/api/types";

export const DUE_OPTIONS = [3, 7, 30] as const;
/** Default region: the API's `country=IN` = in India, open worldwide (GLOBAL), or remote with no country restriction. */
export const DEFAULT_COUNTRY = "IN";

export interface FeedFilters {
  type: OppType | "all";
  remote: boolean;
  country: string; // "" = anywhere; default "IN" (URL: absent = IN, "any" = anywhere)
  min: number;
  due: number | null;
  status: Status | "active"; // "active" = API default (everything except hidden)
  sort: SortKey;
  q: string;
}

const DEFAULTS: FeedFilters = { type: "all", remote: false, country: DEFAULT_COUNTRY, min: 0, due: null, status: "active", sort: "score", q: "" };

function parseFilters(p: URLSearchParams): FeedFilters {
  const type = p.get("type") ?? "";
  const status = p.get("status") ?? "";
  const sort = p.get("sort") ?? "";
  const due = Number(p.get("due"));
  const min = Number(p.get("min"));
  return {
    type: (OPP_TYPES as readonly string[]).includes(type) ? (type as OppType) : "all",
    remote: p.get("remote") === "1",
    country: p.has("country") ? (p.get("country") === "any" ? "" : (p.get("country") as string).toUpperCase()) : DEFAULT_COUNTRY,
    min: Number.isFinite(min) ? Math.min(100, Math.max(0, min)) : 0,
    due: due > 0 ? due : null,
    status: (STATUSES as readonly string[]).includes(status) ? (status as Status) : "active",
    sort: (SORT_KEYS as readonly string[]).includes(sort) ? (sort as SortKey) : "score",
    q: p.get("q") ?? "",
  };
}

/** Feed filters live in the URL (?type=&remote=1&min=60&due=7&sort=deadline&q=) so views are shareable. */
export function useFeedFilters() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(params), [params]);

  const set = useCallback(
    (patch: Partial<FeedFilters>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev); // keeps unrelated params such as ?id=
          const m = { ...parseFilters(prev), ...patch };
          const write = (k: string, v: string | null) => (v ? next.set(k, v) : next.delete(k));
          write("type", m.type === "all" ? null : m.type);
          write("remote", m.remote ? "1" : null);
          write("country", m.country === DEFAULT_COUNTRY ? null : m.country || "any");
          write("min", m.min > 0 ? String(m.min) : null);
          write("due", m.due ? String(m.due) : null);
          write("status", m.status === "active" ? null : m.status);
          write("sort", m.sort === "score" ? null : m.sort);
          write("q", m.q || null);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const reset = useCallback(() => set({ ...DEFAULTS, sort: filters.sort }), [set, filters.sort]);

  const query = useMemo<Omit<OpportunityQuery, "limit" | "offset">>(
    () => ({
      type: filters.type === "all" ? undefined : [filters.type],
      remote: filters.remote ? true : undefined,
      country: filters.country || undefined,
      min_score: filters.min > 0 ? filters.min : undefined,
      due_within_days: filters.due ?? undefined,
      status: filters.status === "active" ? undefined : [filters.status],
      include_expired: filters.status !== "active" ? true : undefined, // explicit status views shouldn't hide old items
      sort: filters.sort,
      q: filters.q.trim() || undefined,
    }),
    [filters],
  );

  const activeCount =
    (filters.type !== "all" ? 1 : 0) +
    (filters.remote ? 1 : 0) +
    (filters.country !== DEFAULT_COUNTRY ? 1 : 0) +
    (filters.min > 0 ? 1 : 0) +
    (filters.due ? 1 : 0) +
    (filters.status !== "active" ? 1 : 0) +
    (filters.q ? 1 : 0);

  return { filters, set, reset, query, activeCount };
}
