import { Clock, Infinity as InfinityIcon } from "lucide-react";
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

/** Live countdown badge. Red <3d, amber <7d, green otherwise, grey Rolling. Exact date on hover/focus. */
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
    label = `${inferred ? "~" : ""}${countdown(deadline, now)}${compact ? "" : " left"}`;
    tip = `${fullDate(deadline)}${inferred ? " (estimated)" : ""}`;
  }

  return (
    <span className={`group relative inline-flex ${className}`}>
      <span
        tabIndex={0}
        aria-label={deadline ? `Deadline ${tip}, ${label}` : "Rolling deadline"}
        className={`tabular inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${s.text} ${s.bg} ${s.border}`}
      >
        {deadline ? (
          <>
            <span className="relative flex size-1.5" aria-hidden>
              {(level === "urgent" || level === "soon") && (
                <span className={`absolute inline-flex size-full animate-ping rounded-full opacity-60 ${s.dot}`} />
              )}
              <span className={`relative inline-flex size-1.5 rounded-full ${s.dot}`} />
            </span>
            <Clock className="size-3" aria-hidden />
          </>
        ) : (
          <InfinityIcon className="size-3" aria-hidden />
        )}
        {label}
      </span>
      <span
        role="tooltip"
        // display:none until hover/focus: an invisible nowrap tooltip would still widen the page at the right edge
        className={`glass-strong pointer-events-none absolute bottom-full ${tipAlign === "right" ? "right-0" : "left-0"} z-30 mb-1.5 hidden rounded-lg px-2.5 py-1.5 text-[11px] whitespace-nowrap text-fg shadow-xl group-focus-within:block group-hover:block`}
      >
        {tip}
      </span>
    </span>
  );
}
