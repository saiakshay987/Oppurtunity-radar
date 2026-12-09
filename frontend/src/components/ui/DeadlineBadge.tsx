import { Infinity as InfinityIcon } from "lucide-react";
import type { DeadlineSource } from "@/api/types";
import { useNow } from "@/lib/clock";
import { countdown, fullDate } from "@/lib/format";
import { DEADLINE_STYLE } from "@/lib/meta";
import { deadlineLevel } from "@/lib/theme";

interface Props {
  deadline: string | null;
  source?: DeadlineSource;
  className?: string;
  /** Hide the "left" suffix for tight spaces. */
  compact?: boolean;
  /** Which edge the tooltip hangs from; use "right" for badges at the right edge of the page. */
  tipAlign?: "left" | "right";
}

/** Live countdown badge (digits in the dot-matrix font).
 *  < 3 days: red fill, white text. < 7 days: white outline + blinking dot. Otherwise a plain outline.
 *  Rolling: dotted outline. Exact date on hover/focus. `data-level` exposes the level to tests and styling. */
export function DeadlineBadge({ deadline, source = "explicit", className = "", compact = false, tipAlign = "left" }: Props) {
  const now = useNow();
  const level = deadlineLevel(deadline, now);
  const s = DEADLINE_STYLE[level];
  const inferred = source === "inferred";

  let label: string;
  let tip: string;
  if (!deadline) {
    label = "Rolling";
    tip = "No fixed deadline - applications are rolling";
  } else if (level === "expired") {
    label = "Closed";
    tip = `Closed ${fullDate(deadline)}`;
  } else {
    label = `${inferred ? "~" : ""}${countdown(deadline, now)}`;
    tip = `${fullDate(deadline)}${inferred ? " (estimated)" : ""}`;
  }
  const digits = !!deadline && level !== "expired";

  return (
    <span className={`group relative inline-flex ${className}`}>
      <span
        tabIndex={0}
        data-level={level}
        aria-label={deadline ? `Deadline ${tip}, ${label}${compact || !digits ? "" : " left"}` : "Rolling deadline"}
        className={`inline-flex min-h-7 items-center gap-1.5 border px-2 py-0.5 whitespace-nowrap ${s.box}`}
      >
        {s.dot !== "none" && (
          <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${s.dot === "blink" ? "animate-blink bg-current" : "bg-white"}`} />
        )}
        {!deadline && <InfinityIcon className="size-3.5" aria-hidden />}
        {digits ? (
          <>
            <span className="dm dm-sm text-[17px] tracking-wide">{label}</span>
            {!compact && <span className="text-[10px] font-medium tracking-[0.06em] uppercase">{" left"}</span>}
          </>
        ) : (
          <span className="text-[10.5px] font-medium tracking-[0.06em] uppercase">{label}</span>
        )}
      </span>
      <span
        role="tooltip"
        // display:none until hover/focus: an invisible nowrap tooltip would still widen the page at the right edge
        className={`panel-2 border-line-strong! pointer-events-none absolute bottom-full ${tipAlign === "right" ? "right-0" : "left-0"} z-30 mb-1.5 hidden px-2.5 py-1.5 text-[11px] whitespace-nowrap text-fg group-focus-within:block group-hover:block`}
      >
        {tip}
      </span>
    </span>
  );
}
