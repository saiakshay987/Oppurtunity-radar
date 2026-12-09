import { describe, expect, it } from "vitest";
import type { OppType, OpportunityWithMatch } from "@/api/types";
import { R_MAX, R_MIN, R_ROLLING_MIN } from "./constants";
import { computeLayout, nodeBrightness, nodeSize, radiusForDays } from "./layout";

const NOW = Date.parse("2026-12-09T00:00:00Z");

function make(id: string, type: OppType, daysAhead: number | null, score = 70): OpportunityWithMatch {
  return {
    id,
    type,
    deadline: daysAhead === null ? null : new Date(NOW + daysAhead * 86_400_000).toISOString(),
    match: { score, reasons: [], missing_skills: [], llm_summary: null },
  } as unknown as OpportunityWithMatch;
}

const dist = (l: ReturnType<typeof computeLayout>, i: number) =>
  Math.hypot(l.positions[i * 3]!, l.positions[i * 3 + 1]!, l.positions[i * 3 + 2]!);

describe("galaxy layout", () => {
  it("is deterministic per id", () => {
    const items = [make("a1", "hackathon", 5), make("b2", "event", 30)];
    const a = computeLayout(items, NOW);
    const b = computeLayout([...items].reverse().reverse(), NOW);
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
  });

  it("puts sooner deadlines closer to the core, rolling in the outer band", () => {
    expect(radiusForDays(1)).toBeLessThan(radiusForDays(10));
    expect(radiusForDays(10)).toBeLessThan(radiusForDays(50));
    expect(radiusForDays(500)).toBeCloseTo(R_MAX);
    expect(radiusForDays(0)).toBeCloseTo(R_MIN);

    const l = computeLayout([make("soon", "internship", 1), make("later", "internship", 40), make("roll", "internship", null)], NOW);
    expect(dist(l, 0)).toBeLessThan(dist(l, 1));
    expect(dist(l, 2)).toBeGreaterThan(R_ROLLING_MIN - 1);
    expect(dist(l, 2)).toBeGreaterThan(dist(l, 1));
  });

  it("handles expired deadlines without going inside the core", () => {
    const l = computeLayout([make("old", "job", -10)], NOW);
    expect(dist(l, 0)).toBeGreaterThan(R_MIN * 0.8);
  });

  it("scales size and brightness with score", () => {
    expect(nodeSize(90)).toBeGreaterThan(nodeSize(30));
    expect(nodeBrightness(90)).toBeGreaterThan(nodeBrightness(30));
    expect(nodeSize(-5)).toBe(nodeSize(0));
    expect(nodeSize(500)).toBe(nodeSize(100));
  });

  it("indexes ids and maps types", () => {
    const l = computeLayout([make("x", "hackathon", 3), make("y", "event", 3), make("z", "job", 3)], NOW);
    expect(l.indexById.get("y")).toBe(1);
    expect(Array.from(l.types)).toEqual([0, 3, 2]);
    expect(l.count).toBe(3);
  });
});
