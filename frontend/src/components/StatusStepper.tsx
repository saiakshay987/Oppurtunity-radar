import { Check } from "lucide-react";
import type { Status } from "@/api/types";
import { PIPELINE, STATUS_SHORT } from "@/lib/meta";

/** Clickable progress stepper: New → Saved → Applied → OA → Interview → Offer.
 *  Done steps are outlined with a check, the current step is filled and carries the red "selected" dot. */
export function StatusStepper({ value, onChange }: { value: Status; onChange: (s: Status) => void }) {
  const idx = PIPELINE.indexOf(value);
  const offPath = idx === -1; // rejected / hidden
  return (
    <ol className="flex items-start" aria-label="Application status">
      {PIPELINE.map((s, i) => {
        const done = !offPath && i < idx;
        const current = !offPath && i === idx;
        return (
          <li key={s} className="relative flex flex-1 flex-col items-center">
            {i > 0 && (
              <span
                aria-hidden
                className={`absolute top-3.5 right-1/2 w-full border-t border-dotted ${done || current ? "border-fg" : "border-line-strong"}`}
              />
            )}
            <button
              type="button"
              onClick={() => onChange(s)}
              aria-current={current ? "step" : undefined}
              aria-label={`Set status to ${STATUS_SHORT[s]}`}
              className={`tabular relative z-10 grid size-7 place-items-center border text-[11px] font-medium hover:bg-fg hover:text-bg ${
                current ? "border-fg bg-fg text-bg" : done ? "border-fg bg-bg text-fg" : "border-line-strong bg-bg text-fg-subtle"
              }`}
            >
              {done ? <Check className="size-3.5" aria-hidden /> : i + 1}
              {current && <span aria-hidden className="absolute -top-1 -right-1 size-2 rounded-full bg-red" />}
            </button>
            <span className={`caps mt-2 text-[9px] tracking-[0.04em] sm:text-[10px] ${current ? "font-medium text-fg" : "text-fg-subtle"}`}>
              {STATUS_SHORT[s]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
