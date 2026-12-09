import { useDraggable } from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import type { OpportunityWithMatch } from "@/api/types";
import { useDrawerId } from "@/hooks/useDrawerId";
import { relative } from "@/lib/format";
import { DeadlineBadge } from "./ui/DeadlineBadge";
import { MatchRing } from "./ui/MatchRing";
import { OrgLogo } from "./ui/OrgLogo";
import { TypeChip } from "./ui/TypeChip";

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
    <div className={`flip relative flex flex-col gap-2.5 border border-line bg-bg p-3 text-fg hover:border-fg ${className}`}>
      <div className="flex items-start gap-2.5">
        <OrgLogo org={item.org} src={item.org_logo} size="sm" />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpen}
            className="line-clamp-2 text-left text-[13px] leading-snug font-medium hover:underline"
          >
            {item.title}
          </button>
          <p className="mt-0.5 truncate text-[12px] text-fg-muted">{item.org}</p>
        </div>
        <button
          type="button"
          aria-label={`Drag ${item.title}. Press space to pick up, arrow keys to move, space to drop.`}
          className="-mr-1 grid size-7 shrink-0 cursor-grab touch-none place-items-center text-fg-subtle hover:bg-fg hover:text-bg active:cursor-grabbing"
          {...handleProps}
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
      </div>
      <TypeChip type={item.type} className="self-start" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DeadlineBadge deadline={item.deadline} source={item.deadline_source} compact />
        <MatchRing score={item.match.score} size={32} />
      </div>
      {item.state.updated_at && (
        <p className="tabular text-[11px] text-fg-subtle">Updated {relative(item.state.updated_at)}</p>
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
