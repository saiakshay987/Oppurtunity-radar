import type { LanguageWeight } from "@/api/types";
import { titleCase } from "@/lib/format";

// No colour: languages are told apart by their label and share, plus a grey ramp (share of --fg mixed into --bg).
const RAMP = [100, 74, 54, 40, 30, 22, 15];
const greyOf = (i: number) => `color-mix(in srgb, var(--color-fg) ${RAMP[i % RAMP.length]}%, var(--color-bg))`;

/** Ranked top languages as a segmented bar, proportional to `weights` (equal segments when the API has none). */
export function LanguageBar({ languages, weights }: { languages: string[]; weights?: LanguageWeight[] | null }) {
  const w = new Map((weights ?? []).map((x) => [x.name, x.weight]));
  const list = weights?.length ? weights.map((x) => x.name) : languages;
  const share = (l: string) => w.get(l) ?? 0;
  if (!list.length) return <p className="text-[13px] text-fg-muted">No languages detected yet.</p>;
  languages = list;
  return (
    <div>
      <div
        role="img"
        aria-label={`Top languages: ${languages.map(titleCase).join(", ")}`}
        className="flex h-3 gap-0.5 border border-line-strong p-px"
      >
        {languages.map((l, i) => (
          <span
            key={l}
            title={w.size ? `${titleCase(l)} ${Math.round(share(l) * 100)}%` : titleCase(l)}
            className="h-full"
            style={{ background: greyOf(i), flex: w.size ? `${Math.max(share(l), 0.02)} 1 0%` : "1 1 0%" }}
          />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-fg-muted">
        {languages.map((l, i) => (
          <li key={l} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 border border-line-strong" style={{ background: greyOf(i) }} aria-hidden />
            {titleCase(l)}
            <span className="tabular text-fg-subtle">{w.size ? `${Math.round(share(l) * 100)}%` : `#${i + 1}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
