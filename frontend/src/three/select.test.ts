import { describe, expect, it } from "vitest";
import type { OpportunityWithMatch } from "@/api/types";
import { GALAXY_MAX, GALAXY_TOP, selectGalaxyItems } from "./select";

const NOW = Date.parse("2026-12-09T00:00:00Z");
const day = 86_400_000;

function make(i: number, score: number, daysAhead: number | null): OpportunityWithMatch {
  return {
    id: `id${i}`,
    deadline: daysAhead === null ? null : new Date(NOW + daysAhead * day).toISOString(),
    match: { score },
  } as unknown as OpportunityWithMatch;
}

describe("selectGalaxyItems", () => {
  it("keeps everything when there are few items", () => {
    const items = [make(1, 50, null), make(2, 60, 5)];
    expect(selectGalaxyItems(items, NOW)).toHaveLength(2);
  });

  it("draws the top 250 by score plus items due within 7 days, up to 300", () => {
    // 600 items: score i/6, deadlines: every 4th due in 1..7 days, the rest 30+ days away
    const items = Array.from({ length: 600 }, (_, i) => make(i, i / 6, i % 4 === 0 ? 1 + (i % 7) : 30 + (i % 20)));
    const out = selectGalaxyItems(items, NOW);
    expect(out).toHaveLength(GALAXY_MAX);
    const top = new Set([...items].sort((a, b) => b.match.score - a.match.score).slice(0, GALAXY_TOP).map((o) => o.id));
    for (const id of top) expect(out.some((o) => o.id === id)).toBe(true);
    const extra = out.filter((o) => !top.has(o.id));
    expect(extra).toHaveLength(GALAXY_MAX - GALAXY_TOP);
    for (const o of extra) expect((Date.parse(o.deadline!) - NOW) / day).toBeLessThanOrEqual(7);
    // the extras are the best-scoring of the due-soon items
    const dueRest = items.filter((o) => !top.has(o.id) && o.deadline && (Date.parse(o.deadline) - NOW) / day <= 7);
    const bestExtraScore = Math.max(...dueRest.map((o) => o.match.score));
    expect(Math.max(...extra.map((o) => o.match.score))).toBe(bestExtraScore);
  });

  it("de-duplicates ids and ignores expired or undated items for the extras", () => {
    const items = [make(1, 90, 2), make(1, 90, 2), ...Array.from({ length: 260 }, (_, i) => make(100 + i, 50 + i / 10, 40)), make(999, 1, -2), make(998, 1, null)];
    const out = selectGalaxyItems(items, NOW);
    expect(out.filter((o) => o.id === "id1")).toHaveLength(1);
    expect(out.some((o) => o.id === "id999" || o.id === "id998")).toBe(false);
  });
});
