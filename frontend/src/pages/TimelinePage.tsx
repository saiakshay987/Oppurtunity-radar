import {
  addDays,
  eachDayOfInterval,
  endOfMonth,
  format,
  getDay,
  isSameDay,
  startOfDay,
  startOfMonth,
} from "date-fns";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useOpportunities } from "@/api/client";
import { OPP_TYPES, type OpportunityWithMatch } from "@/api/types";
import { ExportIcsButton } from "@/components/ExportIcsButton";
import { DeadlineBadge } from "@/components/ui/DeadlineBadge";
import { Segmented } from "@/components/ui/Segmented";
import { TypeGlyph } from "@/components/ui/TypeGlyph";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/States";
import { useDrawerId } from "@/hooks/useDrawerId";
import { STATUS_SHORT, TYPE_LABEL } from "@/lib/meta";

const WINDOW_DAYS = 60;
const COL_W = 60; // px per day in the strip
const dayKey = (d: Date) => format(d, "yyyy-MM-dd");

type View = "strip" | "month";

function DotButton({ item, onOpen, size = "md" }: { item: OpportunityWithMatch; onOpen: () => void; size?: "sm" | "md" }) {
  const dim = size === "sm";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      title={`${item.title} · ${item.org} (${TYPE_LABEL[item.type]})`}
      aria-label={`${item.title}, ${item.org}, ${TYPE_LABEL[item.type]} deadline`}
      className={`grid shrink-0 place-items-center text-fg hover:bg-fg hover:text-bg ${dim ? "size-4" : "size-8 border border-line-strong bg-bg"}`}
    >
      <TypeGlyph type={item.type} className={dim ? "size-2.5" : "size-3"} />
    </button>
  );
}

export default function TimelinePage() {
  const { open } = useDrawerId();
  const [view, setView] = useState<View>("strip");
  const [selected, setSelected] = useState<Date | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const q = useOpportunities({ due_within_days: WINDOW_DAYS, sort: "deadline", limit: 200 });

  const today = useMemo(() => startOfDay(new Date()), []);
  const days = useMemo(() => eachDayOfInterval({ start: today, end: addDays(today, WINDOW_DAYS - 1) }), [today]);
  const lastDay = days[days.length - 1] as Date;

  const byDay = useMemo(() => {
    const m = new Map<string, OpportunityWithMatch[]>();
    for (const o of q.data?.items ?? []) {
      if (!o.deadline) continue;
      const k = dayKey(new Date(o.deadline));
      m.set(k, [...(m.get(k) ?? []), o]);
    }
    return m;
  }, [q.data]);

  const months = useMemo(() => {
    const out: { label: string; count: number }[] = [];
    for (const d of days) {
      const label = format(d, "MMM yyyy");
      const last = out[out.length - 1];
      if (last && last.label === label) last.count++;
      else out.push({ label, count: 1 });
    }
    return out;
  }, [days]);

  const agendaDays = selected ? [selected] : days;
  const total = q.data?.items.filter((o) => o.deadline).length ?? 0;
  const thisWeek = days.slice(0, 7).reduce((n, d) => n + (byDay.get(dayKey(d))?.length ?? 0), 0);

  const scrollBy = (dir: -1 | 1) => scroller.current?.scrollBy({ left: dir * COL_W * 7, behavior: "smooth" });
  const pick = (d: Date) => setSelected((cur) => (cur && isSameDay(cur, d) ? null : d));

  return (
    <div>
      <PageHeader
        title="Timeline"
        subtitle={q.isLoading ? "Loading…" : `${total} deadlines in the next ${WINDOW_DAYS} days · ${thisWeek} this week`}
        actions={
          <>
            <Segmented
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: "strip", label: "Strip" },
                { value: "month", label: "Month" },
              ]}
            />
            <ExportIcsButton />
          </>
        }
      />

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <div className="skeleton h-72" aria-busy="true" aria-label="Loading timeline" />
      ) : (
        <>
          {/* legend */}
          <ul className="caps mb-4 flex flex-wrap gap-x-5 gap-y-1.5 text-[10.5px] text-fg-muted" aria-label="Legend">
            {OPP_TYPES.map((t) => (
              <li key={t} className="inline-flex items-center gap-1.5">
                <TypeGlyph type={t} className="size-2.5 text-fg" />
                {TYPE_LABEL[t]}
              </li>
            ))}
          </ul>

          {view === "strip" ? (
            <section aria-label="Deadline strip" className="panel relative">
              <div className="flex items-center justify-between border-b border-dotted border-line-strong px-3 py-2">
                <span className="text-[12px] text-fg-muted">Scroll sideways · click a day to filter the agenda</span>
                <div className="flex gap-1">
                  <button
                    aria-label="Scroll back a week"
                    onClick={() => scrollBy(-1)}
                    className="btn size-8 px-0"
                  >
                    <ChevronLeft className="size-4" aria-hidden />
                  </button>
                  <button
                    aria-label="Scroll forward a week"
                    onClick={() => scrollBy(1)}
                    className="btn size-8 px-0"
                  >
                    <ChevronRight className="size-4" aria-hidden />
                  </button>
                </div>
              </div>
              <div ref={scroller} className="thin-scrollbar overflow-x-auto" tabIndex={0} role="region" aria-label="Deadlines by day, scrollable">
                <div style={{ width: days.length * COL_W }}>
                  <div className="flex border-b border-line-strong">
                    {months.map((m) => (
                      <div
                        key={m.label}
                        style={{ width: m.count * COL_W }}
                        className="caps sticky left-0 overflow-hidden border-r border-line px-3 py-1.5 text-[11px] font-medium text-fg-muted last:border-r-0"
                      >
                        {m.label}
                      </div>
                    ))}
                  </div>
                  <div className="flex">
                    {days.map((d) => {
                      const items = byDay.get(dayKey(d)) ?? [];
                      const isToday = isSameDay(d, today);
                      const on = selected && isSameDay(selected, d);
                      const weekend = getDay(d) === 0 || getDay(d) === 6;
                      return (
                        <div
                          key={dayKey(d)}
                          style={{ width: COL_W }}
                          className={`flex min-h-[220px] shrink-0 flex-col items-center gap-1.5 border-r border-dotted border-line-strong pb-3 ${weekend ? "bg-surface" : ""} ${on ? "bg-surface-2" : ""}`}
                        >
                          <button
                            type="button"
                            onClick={() => pick(d)}
                            aria-pressed={!!on}
                            aria-label={`${format(d, "EEEE d MMMM")}, ${items.length} deadlines`}
                            className="relative flex w-full flex-col items-center py-2 hover:bg-fg hover:text-bg"
                          >
                            <span className="caps text-[10px] text-fg-subtle">{format(d, "EEE")}</span>
                            <span className={`dm dm-sm mt-1 grid size-7 place-items-center text-[18px] ${isToday ? "bg-fg text-bg" : "text-fg"}`}>
                              {format(d, "d")}
                            </span>
                            {on && <span aria-hidden className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-red" />}
                          </button>
                          <div className="flex flex-col items-center gap-1.5">
                            {items.map((o) => (
                              <DotButton key={o.id} item={o} onOpen={() => open(o.id)} />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {eachMonth(today, lastDay).map((m) => (
                <MonthGrid
                  key={format(m, "yyyy-MM")}
                  month={m}
                  today={today}
                  last={lastDay}
                  byDay={byDay}
                  selected={selected}
                  onPick={pick}
                  onOpen={open}
                />
              ))}
            </div>
          )}

          {/* agenda */}
          <section aria-labelledby="agenda-h" className="mt-12">
            <div className="mb-5 flex items-center gap-3 border-b border-dotted border-line-strong pb-2.5">
              <h2 id="agenda-h" className="caps slashes text-[12px] font-medium">
                {selected ? format(selected, "EEEE, d MMMM") : "Agenda"}
              </h2>
              {selected && (
                <button
                  onClick={() => setSelected(null)}
                  className="btn h-7 px-2 text-[10px]"
                >
                  <X className="size-3" aria-hidden /> Show all
                </button>
              )}
            </div>
            {agendaDays.every((d) => !(byDay.get(dayKey(d))?.length)) ? (
              <EmptyState
                art="calendar"
                title={selected ? "No deadlines that day" : "No deadlines in the next 60 days"}
                body={selected ? "Pick another day on the strip, or show the full agenda." : "Hit Refresh to pull the latest opportunities."}
              />
            ) : (
              <ol className="space-y-7">
                {agendaDays.map((d) => {
                  const items = byDay.get(dayKey(d)) ?? [];
                  if (!items.length) return null;
                  return (
                    <li key={dayKey(d)}>
                      <h3 className="dm dm-sm mb-3 text-[18px] uppercase">
                        {isSameDay(d, today) ? "Today · " : ""}
                        {format(d, "EEE d MMM")}
                      </h3>
                      <ul className="space-y-2">
                        {items.map((o) => (
                          <li key={o.id} className="panel flex flex-wrap items-center gap-3 px-3.5 py-2.5 hover:border-fg">
                            <DotButton item={o} onOpen={() => open(o.id)} />
                            <button
                              type="button"
                              onClick={() => open(o.id)}
                              // min width: on phones the status + countdown wrap below instead of crushing the title to "Full-Sta…"
                              className="min-w-[11rem] flex-1 text-left"
                            >
                              <span className="block truncate text-[13px] font-medium hover:underline">{o.title}</span>
                              <span className="block truncate text-[12px] text-fg-muted">{o.org}</span>
                            </button>
                            <div className="ml-auto flex items-center gap-2">
                              {o.state.status !== "new" && (
                                <span className="caps rounded-full border border-line-strong px-2 py-0.5 text-[10px] text-fg-muted">
                                  {STATUS_SHORT[o.state.status]}
                                </span>
                              )}
                              <DeadlineBadge deadline={o.deadline} source={o.deadline_source} tipAlign="right" />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function eachMonth(from: Date, to: Date): Date[] {
  const out: Date[] = [];
  let cur = startOfMonth(from);
  while (cur <= to) {
    out.push(cur);
    cur = startOfMonth(addDays(endOfMonth(cur), 1));
  }
  return out;
}

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function MonthGrid({
  month,
  today,
  last,
  byDay,
  selected,
  onPick,
  onOpen,
}: {
  month: Date;
  today: Date;
  last: Date;
  byDay: Map<string, OpportunityWithMatch[]>;
  selected: Date | null;
  onPick: (d: Date) => void;
  onOpen: (id: string) => void;
}) {
  const days = eachDayOfInterval({ start: month, end: endOfMonth(month) });
  const lead = getDay(month);
  return (
    <section aria-label={format(month, "MMMM yyyy")} className="panel p-3">
      <h3 className="dm mb-3 px-1 text-[20px] uppercase">{format(month, "MMMM yyyy")}</h3>
      <div className="caps grid grid-cols-7 gap-1 text-center text-[10px] text-fg-subtle" aria-hidden>
        {WEEKDAYS.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {days.map((d) => {
          const inWindow = d >= today && d <= last;
          const items = inWindow ? (byDay.get(dayKey(d)) ?? []) : [];
          const on = selected && isSameDay(selected, d);
          const isToday = isSameDay(d, today);
          return (
            <div
              key={dayKey(d)}
              onClick={() => inWindow && onPick(d)}
              className={`relative flex min-h-[64px] flex-col items-center gap-1 border p-1 ${
                inWindow ? "cursor-pointer border-line hover:border-fg" : "border-transparent text-fg-subtle"
              } ${on ? "border-fg! bg-surface-2" : ""}`}
            >
              <button
                type="button"
                disabled={!inWindow}
                aria-pressed={!!on}
                aria-label={`${format(d, "EEEE d MMMM")}, ${items.length} deadlines`}
                onClick={(e) => {
                  e.stopPropagation();
                  onPick(d);
                }}
                className={`dm dm-sm grid size-5 place-items-center text-[13px] ${isToday ? "bg-fg text-bg" : inWindow ? "text-fg" : "text-fg-subtle"}`}
              >
                {format(d, "d")}
              </button>
              {on && <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-red" />}
              <div className="flex flex-wrap justify-center gap-0.5">
                {items.slice(0, 6).map((o) => (
                  <DotButton key={o.id} item={o} onOpen={() => onOpen(o.id)} size="sm" />
                ))}
              </div>
              {items.length > 6 && <span className="tabular text-[10px] text-fg-subtle">+{items.length - 6}</span>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
