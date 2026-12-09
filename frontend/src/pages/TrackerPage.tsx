import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Kanban } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useOpportunities } from "@/api/client";
import type { OpportunityWithMatch, Status } from "@/api/types";
import { KanbanCard, KanbanCardView } from "@/components/KanbanCard";
import { EmptyState, ErrorState, PageHeader } from "@/components/ui/States";
import { useStatusActions } from "@/hooks/useStatusActions";
import { BOARD_COLUMNS, BOARD_STATUSES } from "@/lib/meta";

// Saved → Applied → OA → Interview → Offer / Rejected  (last lane stacks the two outcomes)
const LANES: Status[][] = [["saved"], ["applied"], ["oa"], ["interview"], ["offer", "rejected"]];
const COL = Object.fromEntries(BOARD_COLUMNS.map((c) => [c.status, c])) as Record<Status, (typeof BOARD_COLUMNS)[number]>;

const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

function Section({ status, items }: { status: Status; items: OpportunityWithMatch[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const col = COL[status];
  return (
    <section
      ref={setNodeRef}
      aria-label={`${col.title}, ${items.length} items`}
      className={`flex min-h-[140px] flex-1 flex-col rounded-2xl border p-2.5 transition-colors ${isOver ? "border-hackathon/50 bg-hackathon/8" : "border-line bg-white/[0.02]"}`}
    >
      <header className="mb-2.5 flex items-center gap-2 px-1">
        <span className={`size-2 rounded-full ${col.tone}`} aria-hidden />
        <h2 className="text-sm font-semibold">{col.title}</h2>
        <span className="tabular ml-auto rounded-full bg-white/8 px-2 py-px text-[11px] text-fg-muted">{items.length}</span>
      </header>
      <div className="flex flex-1 flex-col gap-2.5">
        {items.map((o) => (
          <KanbanCard key={o.id} item={o} />
        ))}
        {items.length === 0 && (
          <p className="grid flex-1 place-items-center rounded-xl border border-dashed border-line px-3 py-6 text-center text-xs text-fg-subtle">
            Drop here · {col.hint}
          </p>
        )}
      </div>
    </section>
  );
}

export default function TrackerPage() {
  const q = useOpportunities({ status: BOARD_STATUSES, include_expired: true, limit: 200, sort: "deadline" });
  const { setStatus } = useStatusActions();
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const byStatus = useMemo(() => {
    const m = Object.fromEntries(BOARD_STATUSES.map((s) => [s, [] as OpportunityWithMatch[]])) as Record<Status, OpportunityWithMatch[]>;
    for (const o of items) m[o.state.status]?.push(o);
    return m;
  }, [items]);
  const active = activeId ? items.find((o) => o.id === activeId) : undefined;

  const title = (id: unknown) => items.find((o) => o.id === id)?.title ?? "item";
  const colTitle = (id: unknown) => COL[id as Status]?.title ?? "a column";
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${title(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${title(active.id)} is over ${colTitle(over.id)}.` : `${title(active.id)} is not over a column.`),
    onDragEnd: ({ active, over }) => (over ? `${title(active.id)} dropped in ${colTitle(over.id)}.` : `${title(active.id)} returned to its column.`),
    onDragCancel: ({ active }) => `Cancelled. ${title(active.id)} stays where it was.`,
  };

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const item = items.find((o) => o.id === e.active.id);
    const to = e.over?.id as Status | undefined;
    if (!item || !to || !BOARD_STATUSES.includes(to)) return;
    setStatus(item, to); // optimistic + "Moved to X" toast with Undo
  }

  const tracked = items.length;
  const applied = items.filter((o) => ["applied", "oa", "interview", "offer"].includes(o.state.status)).length;

  return (
    <div>
      <PageHeader
        title="Tracker"
        subtitle={q.isLoading ? "Loading…" : `${tracked} tracked · ${applied} past the application stage. Drag cards between columns.`}
      />

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <div className="grid auto-cols-[minmax(240px,1fr)] grid-flow-col gap-3 overflow-hidden">
          {LANES.map((l) => (
            <div key={l.join()} className="skeleton h-72 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          {tracked === 0 && (
            <div className="mb-5">
              <EmptyState
                icon={<Kanban className="size-8" />}
                title="Your board is empty"
                body="Save opportunities from the feed and they'll land in the first column."
                action={
                  <Link to="/feed" className="bg-accent-gradient inline-flex h-9 items-center rounded-lg px-4 text-sm font-semibold text-white">
                    Browse the feed
                  </Link>
                }
              />
            </div>
          )}
          <DndContext
            sensors={sensors}
            collisionDetection={collision}
            accessibility={{ announcements }}
            onDragStart={(e: DragStartEvent) => setActiveId(String(e.active.id))}
            onDragEnd={onDragEnd}
            onDragCancel={() => setActiveId(null)}
          >
            <div className="thin-scrollbar -mx-3 grid snap-x snap-mandatory auto-cols-[minmax(264px,1fr)] lg:auto-cols-[minmax(232px,1fr)] grid-flow-col scroll-px-3 gap-3 overflow-x-auto px-3 pb-4 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:scroll-px-0 lg:px-0">
              {LANES.map((lane) => (
                <div key={lane.join()} className="flex snap-start flex-col gap-3">
                  {lane.map((s) => (
                    <Section key={s} status={s} items={byStatus[s]} />
                  ))}
                </div>
              ))}
            </div>
            <DragOverlay dropAnimation={{ duration: 180 }}>
              {active ? <KanbanCardView item={active} className="rotate-2 border-hackathon/40! shadow-2xl" /> : null}
            </DragOverlay>
          </DndContext>
        </>
      )}
    </div>
  );
}
