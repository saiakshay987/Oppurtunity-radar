import { useDraggable } from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import type { OpportunityWithMatch } from "@/api/types";
import { useDrawerId } from "@/hooks/useDrawerId";
import { relative } from "@/lib/format";
import { TYPE_STYLE } from "@/lib/meta";
import { DeadlineBadge } from "./ui/DeadlineBadge";
import { MatchRing } from "./ui/MatchRing";
import { OrgLogo } from "./ui/OrgLogo";

/** Presentational card (also used inside <DragOverlay/>). */
export function KanbanCardView({
  item,
  onOpen,
  handleProps,
  className = "",
}: {
  item: OpportunityWithMatch;
  onOpen?: () => void;
  handleProps?: Record<string, unknown>;
  className?: string;
}) {
  return (
    <div
      className={`glass relative flex flex-col gap-2.5 rounded-xl p-3 transition-colors hover:border-line-strong ${className}`}
    >
      <span aria-hidden className={`absolute inset-y-2.5 left-0 w-0.5 rounded-full ${TYPE_STYLE[item.type].dot}`} />
      <div className="flex items-start gap-2.5">
        <OrgLogo org={item.org} src={item.org_logo} size="sm" />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpen}
            className="line-clamp-2 text-left text-[13px] leading-snug font-semibold hover:underline"
          >
            {item.title}
          </button>
          <p className="mt-0.5 truncate text-xs text-fg-muted">{item.org}</p>
        </div>
        <button
          type="button"
          aria-label={`Drag ${item.title}. Press space to pick up, arrow keys to move, space to drop.`}
          className="-mr-1 grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded-md text-fg-subtle hover:bg-white/8 hover:text-fg active:cursor-grabbing"
          {...handleProps}
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <DeadlineBadge deadline={item.deadline} source={item.deadline_source} compact />
        <MatchRing score={item.match.score} size={32} stroke={3} />
      </div>
      {item.state.updated_at && (
        <p className="tabular text-[10.5px] text-fg-subtle">Updated {relative(item.state.updated_at)}</p>
      )}
    </div>
  );
}

export function KanbanCard({ item }: { item: OpportunityWithMatch }) {
  const { open } = useDrawerId();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: item.id });
  return (
    // pointer/touch listeners on the whole card; keyboard activation is limited to the grip (the activator node)
    <div ref={setNodeRef} {...listeners} className={isDragging ? "opacity-30" : ""}>
      <KanbanCardView
        item={item}
        onOpen={() => open(item.id)}
        handleProps={{ ref: setActivatorNodeRef, ...attributes }}
      />
    </div>
  );
}
