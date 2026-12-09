import { ArrowUpDown, Filter, Globe2, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useInfiniteOpportunities } from "@/api/client";
import { OPP_TYPES, STATUSES, type SortKey } from "@/api/types";
import { CardSkeleton } from "@/components/CardSkeleton";
import { OpportunityCard } from "@/components/OpportunityCard";
import { DotSpinner } from "@/components/ui/DotSpinner";
import { Segmented } from "@/components/ui/Segmented";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/States";
import { Switch } from "@/components/ui/Switch";
import { TypeGlyph } from "@/components/ui/TypeGlyph";
import { DEFAULT_COUNTRY, DUE_OPTIONS, useFeedFilters } from "@/hooks/useFeedFilters";
import { COUNTRY_OPTIONS, STATUS_LABEL, TYPE_LABEL_PLURAL } from "@/lib/meta";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "score", label: "Best match" },
  { value: "deadline", label: "Closing soon" },
  { value: "posted", label: "Newest" },
];

const selectCls = "field-focus h-8 cursor-pointer px-2.5 text-[11px] font-medium tracking-[0.06em] text-fg uppercase";

export default function FeedPage() {
  const { filters, set, reset, query, activeCount } = useFeedFilters();
  const [showAdv, setShowAdv] = useState(false);
  const list = useInfiniteOpportunities(query);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;

  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;

  // infinite scroll
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, items.length]);

  // slider fill for the gradient track
  const sliderStyle = { "--fill": `${filters.min}%` } as React.CSSProperties;

  return (
    <div>
      <PageHeader
        title="Feed"
        subtitle={
          list.isLoading ? "Loading…" : `${total} ${total === 1 ? "opportunity" : "opportunities"}${activeCount ? " match your filters" : ""}`
        }
        actions={
          <>
            <label className="relative inline-flex items-center">
              <span className="sr-only">Sort by</span>
              <ArrowUpDown className="pointer-events-none absolute left-2.5 size-3.5 text-fg-muted" aria-hidden />
              <select
                value={filters.sort}
                onChange={(e) => set({ sort: e.target.value as SortKey })}
                className={`${selectCls} appearance-none pl-8`}
              >
                {SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => setShowAdv((v) => !v)}
              aria-expanded={showAdv}
              aria-controls="adv-filters"
              className="btn h-8 md:hidden"
            >
              <Filter className="size-3.5" aria-hidden /> Filters{activeCount ? ` (${activeCount})` : ""}
            </button>
          </>
        }
      />

      <section aria-label="Filters" className="panel mb-6 space-y-4 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Type"
            value={filters.type}
            onChange={(type) => set({ type })}
            options={[
              { value: "all", label: "All" },
              ...OPP_TYPES.map((t) => ({
                value: t,
                label: (
                  <>
                    <TypeGlyph type={t} className="size-2" />
                    {TYPE_LABEL_PLURAL[t]}
                  </>
                ),
              })),
            ]}
          />
          <button
            type="button"
            aria-pressed={filters.country === DEFAULT_COUNTRY}
            onClick={() => set({ country: filters.country === DEFAULT_COUNTRY ? "" : DEFAULT_COUNTRY })}
            title="In India, open worldwide, or remote with no country restriction"
            className="btn tog h-8 rounded-full px-3.5 text-fg-muted aria-pressed:pr-5"
          >
            <Globe2 className="size-3.5" aria-hidden /> India or remote
          </button>
        </div>

        <div id="adv-filters" className={`${showAdv ? "flex" : "hidden"} flex-wrap items-center gap-x-4 gap-y-3 md:flex`}>
          <Switch checked={filters.remote} onChange={(remote) => set({ remote })} label="Remote only" />

          <label className="caps flex items-center gap-2 text-[10.5px] text-fg-subtle">
            Country
            <select value={filters.country} onChange={(e) => set({ country: e.target.value })} className={selectCls}>
              <option value="">Anywhere</option>
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>

          <label className="caps flex items-center gap-2.5 text-[10.5px] text-fg-subtle">
            Min score
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={filters.min}
              onChange={(e) => set({ min: Number(e.target.value) })}
              style={sliderStyle}
              className="range w-32"
              aria-valuetext={`${filters.min} out of 100`}
            />
            <output className="dm dm-sm w-8 text-right text-[16px] text-fg">{filters.min}</output>
          </label>

          <div className="caps flex items-center gap-2 text-[10.5px] text-fg-subtle" role="group" aria-label="Due within">
            Due in
            <div className="flex gap-1">
              {DUE_OPTIONS.map((d) => {
                const on = filters.due === d;
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set({ due: on ? null : d })}
                    className="btn tog tabular h-8 px-2.5 text-fg-muted"
                  >
                    {d}d
                  </button>
                );
              })}
            </div>
          </div>

          <label className="caps flex items-center gap-2 text-[10.5px] text-fg-subtle">
            Status
            <select
              value={filters.status}
              onChange={(e) => set({ status: e.target.value as typeof filters.status })}
              className={selectCls}
            >
              <option value="active">Any (except hidden)</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>

          {activeCount > 0 && (
            <button
              type="button"
              onClick={reset}
              className="btn ml-auto h-8 border-transparent text-fg-muted"
            >
              <RotateCcw className="size-3.5" aria-hidden /> Reset
            </button>
          )}
        </div>
      </section>

      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.isLoading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading opportunities">
          {Array.from({ length: 6 }, (_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          art="search"
          title="No opportunities match"
          body={activeCount ? "Try loosening a filter - or reset them all." : "Nothing here yet. Hit Refresh to pull in the latest."}
          action={
            activeCount ? (
              <button
                onClick={reset}
                className="btn-solid"
              >
                <RotateCcw className="size-4" aria-hidden /> Clear filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div
            className={`grid gap-5 sm:grid-cols-2 xl:grid-cols-3 ${list.isPlaceholderData ? "opacity-60" : ""}`}
            aria-live="polite"
          >
            {items.map((o) => (
              <OpportunityCard key={o.id} item={o} layout />
            ))}
          </div>
          <div ref={sentinel} className="caps mt-8 flex h-14 items-center justify-center text-[11px] text-fg-subtle">
            {isFetchingNextPage ? (
              <span className="inline-flex items-center gap-2">
                <DotSpinner label="Loading" /> Loading more…
              </span>
            ) : hasNextPage ? (
              <button onClick={() => void fetchNextPage()} className="btn">
                Load more
              </button>
            ) : (
              <span>You've reached the end · {total} total</span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
