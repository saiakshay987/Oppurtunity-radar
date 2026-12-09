import { describe, expect, it } from "vitest";
import type { OppType, OpportunityWithMatch } from "@/api/types";
import {
  COLORS,
  MIN_RT_WIDTH,
  PIXEL_SIZE,
  SHAPE_ID,
  SHAPE_ORDER,
  TYPE_ORDER,
  TYPE_SHAPE,
  TYPE_SHAPE_IDS,
  URGENT_DAYS,
} from "./constants";
import { computeLayout } from "./layout";
import { bayer4, computeGrid, crowdFactor, dither, nodeHalfPx, shapeArea, shapeContains } from "./pixel";
import { buildOrbitPoints } from "./Rings";
import { NODE_FRAG, NODE_VERT, POST_FRAG } from "./shaders";

describe("shape per type", () => {
  it("maps hackathon=diamond, internship=circle, job=square, event=triangle", () => {
    expect(TYPE_SHAPE).toEqual({ hackathon: "diamond", internship: "circle", job: "square", event: "triangle" });
  });

  it("gives every type its own shape (shape, not colour, is the type signal)", () => {
    const shapes = TYPE_ORDER.map((t) => TYPE_SHAPE[t]);
    expect(new Set(shapes).size).toBe(TYPE_ORDER.length);
    expect(new Set(TYPE_SHAPE_IDS).size).toBe(TYPE_ORDER.length);
  });

  it("feeds the shader the shape id of each type, in TYPE_ORDER", () => {
    expect([...TYPE_SHAPE_IDS]).toEqual(TYPE_ORDER.map((t) => SHAPE_ID[TYPE_SHAPE[t]]));
    expect(SHAPE_ORDER.map((s) => SHAPE_ID[s])).toEqual([0, 1, 2, 3]);
  });

  it("the fragment shader implements the same four shape ids", () => {
    expect(NODE_FRAG).toMatch(/shape < 0\.5\) return step\(a\.x \+ a\.y, rr\)/); // 0 diamond
    expect(NODE_FRAG).toMatch(/shape < 1\.5\) return step\(dot\(p, p\), rr \* rr\)/); // 1 circle
    expect(NODE_FRAG).toMatch(/shape < 2\.5\) return step\(max\(a\.x, a\.y\), rr\)/); // 2 square
    expect(NODE_FRAG).toMatch(/step\(a\.x, \(rr - p\.y\) \* 0\.5\)/); // 3 triangle
  });

  it("draws recognisable glyphs on the pixel grid", () => {
    const rr = 3.5; // the smallest node: 7x7 art pixels
    const row = (shape: (typeof SHAPE_ORDER)[number], y: number) => {
      let n = 0;
      for (let x = -3; x <= 3; x++) if (shapeContains(shape, x, y, rr)) n++;
      return n;
    };
    // diamond: 1,3,5,7,5,3,1 (top to bottom)
    expect([3, 2, 1, 0, -1, -2, -3].map((y) => row("diamond", y))).toEqual([1, 3, 5, 7, 5, 3, 1]);
    // square: full 7x7
    expect(shapeArea("square", rr)).toBe(49);
    // triangle: apex row narrow, base row full width, widening monotonically
    const tri = [3, 2, 1, 0, -1, -2, -3].map((y) => row("triangle", y));
    expect(tri[0]).toBe(1);
    expect(tri[6]).toBe(7);
    for (let i = 1; i < tri.length; i++) expect(tri[i]).toBeGreaterThanOrEqual(tri[i - 1]!);
    // circle: round (corners off) but bigger than the diamond and smaller than the square
    expect(shapeContains("circle", 3, 3, rr)).toBe(false);
    expect(shapeContains("circle", 3, 0, rr)).toBe(true);
    expect(shapeArea("circle", rr)).toBeGreaterThan(shapeArea("diamond", rr));
    expect(shapeArea("circle", rr)).toBeLessThan(shapeArea("square", rr));
    // every glyph includes its centre pixel and stays symmetric left-right
    for (const s of SHAPE_ORDER) {
      expect(shapeContains(s, 0, 0, rr)).toBe(true);
      for (let y = -3; y <= 3; y++) for (let x = 1; x <= 3; x++) expect(shapeContains(s, x, y, rr)).toBe(shapeContains(s, -x, y, rr));
    }
  });
});

describe("colour rules", () => {
  it("palette is black / white / greys plus exactly one red accent", () => {
    const grey = (hex: string) => /^#([0-9a-f]{2})\1\1$/i.test(hex);
    expect(grey(COLORS.bg) && grey(COLORS.fg) && grey(COLORS.mid) && grey(COLORS.dim) && grey(COLORS.line)).toBe(true);
    expect(COLORS.red.toLowerCase()).toBe("#d71921");
    expect(COLORS.bg).toBe("#000000");
  });

  it("scene shaders carry no colour besides the red accent", () => {
    expect(NODE_VERT).not.toMatch(/uColors/);
    expect(NODE_FRAG).toMatch(/vec3\(0\.843, 0\.098, 0\.098\)/); // #D71921
    expect(POST_FRAG).toMatch(/BAYER/);
  });
});

describe("pixel grid", () => {
  it("renders at ~1/3 of the canvas, as integer device-pixel cells", () => {
    const g = computeGrid(1440, 440, 1, PIXEL_SIZE);
    expect(g.cell).toBe(3);
    expect(g.w).toBe(480);
    expect(g.h).toBe(Math.ceil(440 / 3));
    expect(g.cellCss).toBe(3);
  });

  it("never goes below 160 art pixels wide", () => {
    const phone = computeGrid(375, 420, 1, PIXEL_SIZE);
    expect(phone.w).toBeGreaterThanOrEqual(MIN_RT_WIDTH);
    expect(phone.cell).toBe(2);
    const tiny = computeGrid(200, 200, 1, PIXEL_SIZE);
    expect(tiny.w).toBeGreaterThanOrEqual(MIN_RT_WIDTH);
    expect(tiny.cell).toBe(1);
  });

  it("scales with devicePixelRatio and only rounds into dots when cells are big", () => {
    const hi = computeGrid(1440, 440, 2, PIXEL_SIZE);
    expect(hi.cell).toBe(6);
    expect(hi.cellCss).toBe(3);
    expect(hi.dots).toBe(true);
    expect(computeGrid(1440, 440, 1, PIXEL_SIZE).dots).toBe(true); // 3 device px is the threshold
    expect(computeGrid(375, 420, 1, PIXEL_SIZE).dots).toBe(false);
  });

  it("a larger pixel size (quality tier 1) gives a smaller render target", () => {
    expect(computeGrid(1440, 440, 1, PIXEL_SIZE * 1.6).w).toBeLessThan(computeGrid(1440, 440, 1, PIXEL_SIZE).w);
  });
});

describe("dither", () => {
  it("bayer thresholds are a permutation of 16 distinct levels in (0, 1)", () => {
    const seen = new Set<number>();
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) seen.add(bayer4(x, y));
    expect(seen.size).toBe(16);
    expect(Math.min(...seen)).toBeGreaterThan(0);
    expect(Math.max(...seen)).toBeLessThan(1);
    expect(bayer4(4, 4)).toBe(bayer4(0, 0)); // tiles every 4 pixels
  });

  it("maps luminance to black / mid grey / white", () => {
    expect(dither(0, 0.5, true)).toBe(0);
    expect(dither(1, 0.5, true)).toBe(2);
    expect(dither(0.5, 0.9, true)).toBe(1);
    expect(dither(0.25, 0.1, true)).toBe(1);
    expect(dither(0.25, 0.9, true)).toBe(0);
  });

  it("covers an increasing share of pixels as luminance rises", () => {
    const share = (lum: number, twoTone: boolean) => {
      let on = 0;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) on += dither(lum, bayer4(x, y), twoTone) > 0 ? 1 : 0;
      return on / 16;
    };
    expect(share(0.2, false)).toBeLessThan(share(0.5, false));
    expect(share(0.5, false)).toBeLessThan(share(0.8, false));
    expect(share(0.5, false)).toBeCloseTo(0.5, 1);
    // 1-bit mode never yields the mid tone
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) expect(dither(0.6, bayer4(x, y), false)).not.toBe(1);
  });
});

describe("node radius", () => {
  it("is always k + 0.5 and at least a 5x5 glyph", () => {
    for (const depth of [5, 20, 42, 90]) for (const n of [0, 0.5, 1]) {
      const rr = nodeHalfPx(n, depth, 1);
      expect(rr % 1).toBe(0.5);
      expect(rr).toBeGreaterThanOrEqual(2.5);
    }
  });

  it("grows with match score and with proximity, and shrinks when filtered out or crowded", () => {
    expect(nodeHalfPx(1, 42, 1)).toBeGreaterThan(nodeHalfPx(0, 42, 1));
    expect(nodeHalfPx(0.5, 8, 1)).toBeGreaterThan(nodeHalfPx(0.5, 42, 1));
    expect(nodeHalfPx(1, 42, 1, 0)).toBeLessThanOrEqual(nodeHalfPx(1, 42, 1, 1));
    expect(crowdFactor(3000)).toBe(0.6);
    expect(crowdFactor(40)).toBe(1);
  });
});

describe("urgent flag + orbit dots", () => {
  const NOW = Date.parse("2026-12-09T00:00:00Z");
  const make = (id: string, type: OppType, days: number | null) =>
    ({
      id,
      type,
      deadline: days === null ? null : new Date(NOW + days * 86_400_000).toISOString(),
      match: { score: 70, reasons: [], missing_skills: [], llm_summary: null },
    }) as unknown as OpportunityWithMatch;

  it("flags only deadlines 0..3 days away (red centre dot)", () => {
    const l = computeLayout([make("a", "job", 1), make("b", "job", URGENT_DAYS + 0.5), make("c", "job", null), make("d", "job", -2), make("e", "job", 0.2)], NOW);
    expect(Array.from(l.urgent)).toEqual([1, 0, 0, 0, 1]);
  });

  it("builds a finite set of single-pixel orbit points", () => {
    const { positions, lum } = buildOrbitPoints();
    expect(positions.length).toBe(lum.length * 3);
    expect(lum.length).toBeGreaterThan(200);
    expect(lum.length).toBeLessThan(2500);
    expect(positions.every(Number.isFinite)).toBe(true);
    expect(Math.max(...lum)).toBeLessThanOrEqual(1);
  });
});
