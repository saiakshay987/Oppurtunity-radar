// STUB (owner: Agent D). Replace with the real R3F scene. Keep the props interface stable.
// Must lazy-load three.js and fall back to a 2D gradient when WebGL is unavailable.
import type { OpportunityGalaxyProps } from "./types";

export function OpportunityGalaxy({ items, filterType }: OpportunityGalaxyProps) {
  const count = filterType ? items.filter((i) => i.type === filterType).length : items.length;
  return (
    <div
      className="relative h-full min-h-64 w-full overflow-hidden rounded-[var(--radius-card)] border border-line"
      style={{ background: "radial-gradient(ellipse at 30% 40%, rgb(139 92 246 / .25), transparent 60%), radial-gradient(ellipse at 70% 60%, rgb(34 211 238 / .18), transparent 55%), #07080c" }}
    >
      <span className="absolute bottom-3 left-4 text-xs text-fg-subtle tabular">galaxy stub · {count} items</span>
    </div>
  );
}

export default OpportunityGalaxy;
