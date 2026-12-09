import { Check } from "lucide-react";
import type { Status } from "@/api/types";
import { PIPELINE, STATUS_SHORT } from "@/lib/meta";

/** Clickable progress stepper: New → Saved → Applied → OA → Interview → Offer. */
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
                className={`absolute top-3.5 right-1/2 h-px w-full ${done || current ? "bg-accent-gradient" : "bg-line-strong"}`}
              />
            )}
            <button
              type="button"
              onClick={() => onChange(s)}
              aria-current={current ? "step" : undefined}
              aria-label={`Set status to ${STATUS_SHORT[s]}`}
              className={`relative z-10 grid size-7 place-items-center rounded-full border text-[11px] font-semibold transition-all ${
                current
                  ? "bg-accent-gradient border-transparent text-white shadow-[0_0_16px_rgb(139_92_246/0.6)]"
                  : done
                    ? "border-hackathon/50 bg-hackathon/20 text-hackathon"
                    : "border-line-strong bg-surface text-fg-subtle hover:text-fg"
              }`}
            >
              {done ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </button>
            <span className={`mt-1.5 text-[10.5px] ${current ? "font-semibold text-fg" : "text-fg-subtle"}`}>
              {STATUS_SHORT[s]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
