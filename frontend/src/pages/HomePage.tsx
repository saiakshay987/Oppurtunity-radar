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
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useDrawerId } from "@/hooks/useDrawerId";
import { useIdleReady } from "@/hooks/useIdleReady";
import { relative } from "@/lib/format";
import { TYPE_LABEL_PLURAL, TYPE_STYLE } from "@/lib/meta";

// three.js stays out of the main bundle; owned by Agent D.
const OpportunityGalaxy = lazy(() => import("@/three").then((m) => ({ default: m.OpportunityGalaxy })));

function GalaxyFallback() {
  return (
    <div
      aria-hidden
      className="absolute inset-0"
      style={{
        background:
          "radial-gradient(ellipse at 30% 40%, rgb(139 92 246 / .28), transparent 60%), radial-gradient(ellipse at 72% 62%, rgb(34 211 238 / .2), transparent 55%), #07080c",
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
    <div className="space-y-8">
      {/* ---- hero / galaxy */}
      <section
        aria-label="Opportunity galaxy"
        className="relative h-[420px] overflow-hidden rounded-3xl border border-line sm:h-[440px]"
      >
        <GalaxyBoundary>
          <Suspense fallback={<GalaxyFallback />}>
            {galaxyItems && idle ? (
              // fades in over the 2D gradient; the section already draws the border, so drop the galaxy's own
              <div className="animate-fade-in absolute inset-0 [&>div]:rounded-none [&>div]:border-0">
                <OpportunityGalaxy items={galaxyItems} selectedId={selectedId ?? undefined} onSelect={open} filterType={filterType} />
              </div>
            ) : (
              <GalaxyFallback />
            )}
          </Suspense>
        </GalaxyBoundary>

        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-bg from-10% via-bg/45 via-45% to-bg/20 p-5 sm:from-bg/90 sm:via-transparent sm:to-bg/30 sm:p-7">
          <div className="flex items-start justify-between gap-3">
            <p className="glass rounded-full px-3 py-1 text-[11px] font-medium tracking-[0.18em] text-fg-muted uppercase">
              Mission control
            </p>
            {s?.last_refresh_at && (
              <p className="tabular glass mr-6 hidden rounded-full px-3 py-1 text-[11px] text-fg-muted sm:block">
                synced {relative(s.last_refresh_at)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                <span className="text-accent-gradient">{total === undefined ? "—" : <CountUp value={total} />}</span> opportunities in orbit
              </h1>
              <p className="mt-1.5 max-w-md text-sm text-fg-muted">
                Ranked against your resume, GitHub and preferences. Click a star to open it.
              </p>
            </div>
            <div className="pointer-events-auto flex flex-wrap gap-1.5" role="group" aria-label="Filter galaxy by type">
              {OPP_TYPES.map((t) => {
                const on = filterType === t;
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFilterType(on ? undefined : t)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-xl transition-colors ${on ? `${TYPE_STYLE[t].bg} ${TYPE_STYLE[t].text} ${TYPE_STYLE[t].border}` : "border-line bg-white/5 text-fg-muted hover:text-fg"}`}
                  >
                    <span className={`size-2 rounded-full ${TYPE_STYLE[t].dot}`} aria-hidden />
                    {TYPE_LABEL_PLURAL[t]}
                    {s && <span className={`tabular ${on ? "opacity-80" : "text-fg-subtle"}`}>{s.by_type[t]}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ---- stat tiles */}
      <section aria-label="Stats" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="New today" value={s?.new_since_last_visit} hint="Fetched in the last 24h" icon={Inbox} to="/feed?sort=posted" tone="text-hackathon" loading={stats.isLoading} />
        <StatTile label="Due this week" value={s?.due_this_week} hint="Deadlines in 7 days" icon={CalendarClock} to="/feed?due=7&sort=deadline" tone="text-deadline-soon" loading={stats.isLoading} />
        <StatTile label="Applied" value={s?.by_status.applied} hint="Waiting to hear back" icon={Send} to="/tracker" tone="text-job" loading={stats.isLoading} />
        <StatTile label="Interviews" value={s?.by_status.interview} hint="In the hot seat" icon={Users} to="/tracker" tone="text-internship" loading={stats.isLoading} />
      </section>

      {/* ---- closing soon */}
      <section aria-labelledby="closing-h">
        <div className="mb-3 flex items-end justify-between">
          <h2 id="closing-h" className="text-lg font-semibold">
            Closing soon
          </h2>
          <Link to="/feed?due=7&sort=deadline" className="text-sm text-fg-muted hover:text-fg">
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
          <EmptyState title="Nothing closing this week" body="Breathe. New deadlines will show up here as they get close." />
        )}
      </section>

      {/* ---- top matches */}
      <section aria-labelledby="top-h">
        <div className="mb-3 flex items-end justify-between">
          <h2 id="top-h" className="text-lg font-semibold">
            Top matches
          </h2>
          <Link to="/feed" className="text-sm text-fg-muted hover:text-fg">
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
              <Link to="/profile" className="bg-accent-gradient inline-flex h-9 items-center rounded-lg px-4 text-sm font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.98]">
                Set up profile
              </Link>
            }
          />
        )}
      </section>
    </div>
  );
}
