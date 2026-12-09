import { CalendarClock, Inbox, Send, Users } from "lucide-react";
import { Component, lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useOpportunities, useStats } from "@/api/client";
import type { OppType } from "@/api/types";
import { OPP_TYPES } from "@/api/types";
import { CardRail } from "@/components/CardRail";
import { CardSkeleton } from "@/components/CardSkeleton";
import { OpportunityCard } from "@/components/OpportunityCard";
import { StatTile } from "@/components/StatTile";
import { CountUp } from "@/components/ui/CountUp";
import { TypeGlyph } from "@/components/ui/TypeGlyph";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useDrawerId } from "@/hooks/useDrawerId";
import { useIdleReady } from "@/hooks/useIdleReady";
import { relative } from "@/lib/format";
import { TYPE_LABEL_PLURAL } from "@/lib/meta";

// three.js stays out of the main bundle; owned by Agent D.
const OpportunityGalaxy = lazy(() => import("@/three").then((m) => ({ default: m.OpportunityGalaxy })));

function GalaxyFallback() {
  // 2D fallback: black screen with a dot grid (no WebGL needed)
  return (
    <div
      aria-hidden
      className="absolute inset-0 bg-bg"
      style={{
        backgroundImage: "radial-gradient(circle, rgb(255 255 255 / .22) 1px, transparent 1.5px)",
        backgroundSize: "14px 14px",
        backgroundPosition: "7px 7px",
      }}
    />
  );
}

/** If the 3D module throws at runtime, degrade silently to the 2D gradient. */
class GalaxyBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn("[galaxy] falling back to 2D:", e);
  }
  render() {
    return this.state.failed ? <GalaxyFallback /> : this.props.children;
  }
}

export default function HomePage() {
  const { id: selectedId, open } = useDrawerId();
  const [filterType, setFilterType] = useState<OppType | undefined>();
  const stats = useStats();
  // three.js (~175 kB gz + shader compiles) starts after load + idle + first interaction (or 8 s):
  // cards, stats and the first tap are never blocked by it. The 2D gradient holds the hero until then.
  const idle = useIdleReady();
  // The 200-item galaxy payload is only fetched once the galaxy is about to mount.
  const all = useOpportunities({ limit: 200, sort: "score" }, { enabled: idle });
  // ~4 cards are visible at 1440px; "View all" covers the rest, so 8 keeps the DOM light.
  const closing = useOpportunities({ due_within_days: 7, sort: "deadline", limit: 8 });
  const top = useOpportunities({ sort: "score", limit: 6, status: ["new", "saved"] });

  // The galaxy re-computes its layout whenever this array's identity changes, so keep it stable between renders.
  const galaxyItems = useMemo(() => all.data?.items, [all.data]);

  const total = stats.data?.total;
  const s = stats.data;

  return (
    <div className="space-y-12">
      {/* ---- hero / galaxy: a black "screen" in both themes (data-theme=dark scopes the dark tokens) */}
      <section
        aria-label="Opportunity galaxy"
        data-theme="dark"
        className="relative h-[440px] overflow-hidden border border-line-strong bg-bg text-fg sm:h-[460px]"
      >
        <GalaxyBoundary>
          <Suspense fallback={<GalaxyFallback />}>
            {galaxyItems && idle ? (
              // fades in over the 2D fallback; the section already draws the border, so drop the galaxy's own.
              // The canvas is desaturated with a CSS filter so the scene sits inside the black-and-white palette.
              <div className="animate-fade-in absolute inset-0 grayscale [&>div]:rounded-none [&>div]:border-0">
                <OpportunityGalaxy items={galaxyItems} selectedId={selectedId ?? undefined} onSelect={open} filterType={filterType} />
              </div>
            ) : (
              <GalaxyFallback />
            )}
          </Suspense>
        </GalaxyBoundary>

        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="caps slashes border border-line-strong bg-bg px-2.5 py-1 text-[11px] font-bold text-fg">Mission control</p>
            {s?.last_refresh_at && (
              <p className="tabular mr-10 hidden border border-line-strong bg-bg px-2.5 py-1 text-[11px] text-fg-muted sm:block">
                synced {relative(s.last_refresh_at)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="max-w-xl border border-line-strong bg-bg p-4">
              <h1 className="dm text-[26px] tracking-wide uppercase sm:text-[36px]">
                {total === undefined ? "—" : <CountUp value={total} />} opportunities in orbit
              </h1>
              <p className="mt-3 max-w-md text-[12px] text-fg-muted">
                Ranked against your resume, GitHub and preferences. Click a star to open it.
              </p>
            </div>
            <div className="pointer-events-auto flex flex-wrap gap-1.5 bg-bg p-1.5" role="group" aria-label="Filter galaxy by type">
              {OPP_TYPES.map((t) => {
                const on = filterType === t;
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFilterType(on ? undefined : t)}
                    className="btn tog h-8 rounded-full px-3 text-[10.5px] aria-pressed:pr-5"
                  >
                    <TypeGlyph type={t} className="size-2" />
                    {TYPE_LABEL_PLURAL[t]}
                    {s && <span className="tabular opacity-100">{s.by_type[t]}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ---- stat tiles */}
      <section aria-label="Stats" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="New today" value={s?.new_since_last_visit} hint="Fetched in the last 24h" icon={Inbox} to="/feed?sort=posted" loading={stats.isLoading} />
        <StatTile label="Due this week" value={s?.due_this_week} hint="Deadlines in 7 days" icon={CalendarClock} to="/feed?due=7&sort=deadline" loading={stats.isLoading} />
        <StatTile label="Applied" value={s?.by_status.applied} hint="Waiting to hear back" icon={Send} to="/tracker" loading={stats.isLoading} />
        <StatTile label="Interviews" value={s?.by_status.interview} hint="In the hot seat" icon={Users} to="/tracker" loading={stats.isLoading} />
      </section>

      {/* ---- closing soon */}
      <section aria-labelledby="closing-h">
        <div className="mb-5 flex items-end justify-between border-b border-dotted border-line-strong pb-2.5">
          <h2 id="closing-h" className="caps slashes text-[12px] font-bold">
            Closing soon
          </h2>
          <Link to="/feed?due=7&sort=deadline" className="caps text-[11px] text-fg-muted hover:bg-fg hover:text-bg">
            View all →
          </Link>
        </div>
        {closing.isError ? (
          <ErrorState error={closing.error} onRetry={() => void closing.refetch()} />
        ) : closing.isLoading ? (
          <div className="no-scrollbar flex gap-4 overflow-hidden">
            {[0, 1, 2, 3].map((i) => (
              <CardSkeleton key={i} className="w-[300px] shrink-0" />
            ))}
          </div>
        ) : closing.data && closing.data.items.length ? (
          <CardRail label="Closing soon">
            {closing.data.items.map((o) => (
              <div key={o.id} className="w-[300px] shrink-0 snap-start sm:w-[320px]">
                <OpportunityCard item={o} />
              </div>
            ))}
          </CardRail>
        ) : (
          <EmptyState art="calendar" title="Nothing closing this week" body="Breathe. New deadlines will show up here as they get close." />
        )}
      </section>

      {/* ---- top matches */}
      <section aria-labelledby="top-h">
        <div className="mb-5 flex items-end justify-between border-b border-dotted border-line-strong pb-2.5">
          <h2 id="top-h" className="caps slashes text-[12px] font-bold">
            Top matches
          </h2>
          <Link to="/feed" className="caps text-[11px] text-fg-muted hover:bg-fg hover:text-bg">
            Open feed →
          </Link>
        </div>
        {top.isError ? (
          <ErrorState error={top.error} onRetry={() => void top.refetch()} />
        ) : top.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : top.data && top.data.items.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {top.data.items.map((o) => (
              <OpportunityCard key={o.id} item={o} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="No matches yet"
            body="Upload your resume and set preferences so OppRadar can rank things for you."
            action={
              <Link to="/profile" className="btn-solid">
                Set up profile
              </Link>
            }
          />
        )}
      </section>
    </div>
  );
}
