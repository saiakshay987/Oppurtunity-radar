import type { LanguageWeight } from "@/api/types";
import { hueOf, titleCase } from "@/lib/format";

const KNOWN: Record<string, string> = {
  python: "#3572A5",
  typescript: "#3178c6",
  javascript: "#f1e05a",
  "jupyter-notebook": "#DA5B0B",
  "jupyter notebook": "#DA5B0B",
  go: "#00ADD8",
  rust: "#dea584",
  java: "#b07219",
  "c++": "#f34b7d",
  c: "#8a8a8a",
  "c#": "#178600",
  html: "#e34c26",
  css: "#563d7c",
  shell: "#89e051",
  kotlin: "#A97BFF",
  swift: "#F05138",
  ruby: "#CC342D",
  php: "#4F5D95",
  sql: "#e38c00",
};
const colorOf = (l: string) => KNOWN[l.toLowerCase()] ?? `hsl(${hueOf(l)} 65% 60%)`;

/** Ranked top languages as a segmented bar, proportional to `weights` (equal segments when the API has none). */
export function LanguageBar({ languages, weights }: { languages: string[]; weights?: LanguageWeight[] | null }) {
  const w = new Map((weights ?? []).map((x) => [x.name, x.weight]));
  const list = weights?.length ? weights.map((x) => x.name) : languages;
  const share = (l: string) => w.get(l) ?? 0;
  if (!list.length) return <p className="text-sm text-fg-muted">No languages detected yet.</p>;
  languages = list;
  return (
    <div>
      <div
        role="img"
        aria-label={`Top languages: ${languages.map(titleCase).join(", ")}`}
        className="flex h-2.5 gap-0.5 overflow-hidden rounded-full"
      >
        {languages.map((l) => (
          <span
            key={l}
            title={w.size ? `${titleCase(l)} ${Math.round(share(l) * 100)}%` : titleCase(l)}
            className="h-full"
            style={{ background: colorOf(l), flex: w.size ? `${Math.max(share(l), 0.02)} 1 0%` : "1 1 0%" }}
          />
        ))}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-fg-muted">
        {languages.map((l, i) => (
          <li key={l} className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: colorOf(l) }} aria-hidden />
            {titleCase(l)}
            <span className="tabular text-fg-subtle">{w.size ? `${Math.round(share(l) * 100)}%` : `#${i + 1}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
