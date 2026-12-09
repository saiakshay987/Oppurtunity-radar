import type { OppType } from "@/api/types";

/** Type shape, drawn as inline SVG so it renders identically everywhere (font fallbacks differ for ◆ ● ■ ▲):
 *  hackathon = ◆, internship = ●, job = ■, event = ▲. Decorative: the text label always sits next to it. */
export function TypeGlyph({ type, className = "size-2.5" }: { type: OppType; className?: string }) {
  return (
    <svg viewBox="0 0 10 10" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden focusable="false">
      {type === "hackathon" && <path d="M5 0 10 5 5 10 0 5Z" />}
      {type === "internship" && <circle cx="5" cy="5" r="5" />}
      {type === "job" && <rect width="10" height="10" />}
      {type === "event" && <path d="M5 .5 10 9.5H0Z" />}
    </svg>
  );
}
