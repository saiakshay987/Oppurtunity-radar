// Tooltip anchored to a node in 3D space (owner: Agent D).
import { Html } from "@react-three/drei";
import { useMemo } from "react";
import type { OpportunityWithMatch } from "@/api/types";
import { TYPE_COLORS, deadlineLevel } from "@/lib/theme";
import { formatCountdown } from "./format";

const LEVEL_COLOR = {
  urgent: "var(--color-deadline-urgent)",
  soon: "var(--color-deadline-soon)",
  ok: "var(--color-deadline-ok)",
  rolling: "var(--color-deadline-rolling)",
  expired: "var(--color-deadline-rolling)",
} as const;

interface Props {
  item: OpportunityWithMatch;
  position: [number, number, number];
}

export function HoverTooltip({ item, position }: Props) {
  const { text, color } = useMemo(() => {
    const now = Date.now();
    return { text: formatCountdown(item.deadline, now), color: LEVEL_COLOR[deadlineLevel(item.deadline, now)] };
  }, [item.deadline]);

  return (
    <Html position={position} zIndexRange={[40, 0]} style={{ pointerEvents: "none" }}>
      <div
        className="glass-strong w-56 -translate-y-1/2 translate-x-4 rounded-xl px-3 py-2.5 text-left shadow-lg"
        style={{ borderColor: `${TYPE_COLORS[item.type]}55` }}
        role="tooltip"
      >
        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider" style={{ color: TYPE_COLORS[item.type] }}>
          <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: TYPE_COLORS[item.type], boxShadow: `0 0 8px ${TYPE_COLORS[item.type]}` }} />
          {item.type}
          <span className="tabular ml-auto text-fg-muted">{Math.round(item.match.score)}%</span>
        </div>
        <div className="line-clamp-2 text-[13px] font-semibold leading-snug text-fg">{item.title}</div>
        <div className="mt-0.5 truncate text-xs text-fg-muted">{item.org}</div>
        <div className="tabular mt-1.5 text-[11px]" style={{ color }}>
          {text}
        </div>
      </div>
    </Html>
  );
}
