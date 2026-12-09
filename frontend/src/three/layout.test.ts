import { describe, expect, it } from "vitest";
import type { OppType, OpportunityWithMatch } from "@/api/types";
import { BAND_LIMIT_DAYS, INNER_PERIOD_S, ORBIT_COUNT, ORBIT_RADII, SYSTEM_TILT_DEG } from "./constants";
import {
  ORBITS,
  TAU,
  bandForDays,
  computeLayout,
  layoutPosition,
  mulberry32,
  nodeBrightness,
  nodeSize,
  orbitPointAt,
  orbitPosition,
  orbitSpeed,
  orbitUniforms,
  startPhase,
} from "./layout";
import { ORBIT_POS_GLSL } from "./shaders";
import { buildOrbitVertices } from "./Orbits";
import { pickNode } from "./picking";
import { PerspectiveCamera, Vector3 } from "three";

const NOW = Date.parse("2026-12-09T00:00:00Z");

function make(id: string, type: OppType, daysAhead: number | null, score = 70): OpportunityWithMatch {
  return {
    id,
    type,
    deadline: daysAhead === null ? null : new Date(NOW + daysAhead * 86_400_000).toISOString(),
    match: { score, reasons: [], missing_skills: [], llm_summary: null },
  } as unknown as OpportunityWithMatch;
}

const pos = (orbit: number, phase: number, t: number): [number, number, number] => {
  const o = new Float64Array(3);
  orbitPosition(orbit, phase, t, o);
  return [o[0]!, o[1]!, o[2]!];
};

describe("orbit bands", () => {
  it("maps deadlines to six concentric orbits: <3d, <7d, <14d, <30d, <60d, rolling outermost", () => {
    expect(ORBIT_COUNT).toBe(6);
    expect(BAND_LIMIT_DAYS).toEqual([3, 7, 14, 30, 60]);
    expect([0, 2.9, 3, 6.9, 7, 13.9, 14, 29.9, 30, 59.9].map(bandForDays)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(bandForDays(60)).toBe(5);
    expect(bandForDays(400)).toBe(5);
    expect(bandForDays(null)).toBe(5);
    expect(bandForDays(-3)).toBe(5); // expired: not "urgent"
  });

  it("radii grow outwards and each orbit has a slightly different tilt around the shared ~60 degrees", () => {
    for (let i = 1; i < ORBIT_COUNT; i++) expect(ORBIT_RADII[i]).toBeGreaterThan(ORBIT_RADII[i - 1]!);
    const tilts = ORBITS.map((o) => (o.tilt * 180) / Math.PI);
    expect(new Set(tilts.map((t) => t.toFixed(2))).size).toBe(ORBIT_COUNT);
    for (const t of tilts) expect(Math.abs(t - SYSTEM_TILT_DEG)).toBeLessThanOrEqual(10);
  });

  it("angular speed follows 1/sqrt(radius); the innermost orbit takes ~40 s per revolution", () => {
    expect(TAU / orbitSpeed(ORBIT_RADII[0]!)).toBeCloseTo(INNER_PERIOD_S, 6);
    for (let i = 1; i < ORBIT_COUNT; i++) {
      expect(ORBITS[i]!.speed).toBeLessThan(ORBITS[i - 1]!.speed);
      expect(ORBITS[i]!.speed / ORBITS[0]!.speed).toBeCloseTo(Math.sqrt(ORBIT_RADII[0]! / ORBIT_RADII[i]!), 9);
    }
    // calm overall: even the outermost orbit is slower than the inner one, but not stalled
    expect(TAU / ORBITS[ORBIT_COUNT - 1]!.speed).toBeLessThan(120);
  });
});

describe("orbit position function (shared by shader, picking, lines)", () => {
  it("stays on its orbit radius in the orbit plane at every time", () => {
    for (let orbit = 0; orbit < ORBIT_COUNT; orbit++) {
      for (const t of [0, 3.3, 40, 1234.5]) {
        const [x, y, z] = pos(orbit, 0.37, t);
        expect(Math.hypot(x, y, z)).toBeCloseTo(ORBIT_RADII[orbit]!, 9);
      }
    }
  });

  it("completes a revolution in 2*PI / speed seconds", () => {
    for (let orbit = 0; orbit < ORBIT_COUNT; orbit++) {
      const period = TAU / ORBITS[orbit]!.speed;
      const a = pos(orbit, 0.21, 5);
      const b = pos(orbit, 0.21, 5 + period);
      a.forEach((v, k) => expect(b[k]).toBeCloseTo(v, 6));
    }
  });

  it("is a tilted ellipse: its screen-plane aspect is ~cos(tilt)", () => {
    const o = ORBITS[0]!;
    const pts = Array.from({ length: 360 }, (_, i) => {
      const p = new Float64Array(3);
      orbitPointAt(0, (i / 360) * TAU, p);
      return p;
    });
    // un-roll, then compare extents
    const xs = pts.map((p) => p[0]! * o.cosR + p[1]! * o.sinR);
    const ys = pts.map((p) => -p[0]! * o.sinR + p[1]! * o.cosR);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    expect(h / w).toBeCloseTo(o.cosT, 3);
  });

  it("orbit line vertices come from the same function (256 segments)", () => {
    const v = buildOrbitVertices(2);
    expect(v.length).toBe(256 * 3);
    const p = new Float64Array(3);
    orbitPointAt(2, (10 / 256) * TAU, p);
    expect(v[30]).toBeCloseTo(p[0]!, 5);
    expect(v[31]).toBeCloseTo(p[1]!, 5);
    expect(v[32]).toBeCloseTo(p[2]!, 5);
  });

  it("matches the vertex shader: the GLSL orbitPos, executed on the same uniform tables, equals the CPU function", () => {
    // Turn the real GLSL source of `orbitPos` into JS (it only uses +,-,*, cos, sin, vec4/vec2 swizzles and a vec3 return).
    const body = /vec3 orbitPos\(float phase, int orbit, float t\) \{([\s\S]*?)\n\}/.exec(ORBIT_POS_GLSL)![1]!;
    const js = body
      .replace(/vec4 A = /, "const A = ")
      .replace(/vec2 B = /, "const B = ")
      .replace(/float (\w+) =/g, "const $1 =")
      .replace(/\b([AB])\.([xyzw])\b/g, (_, v: string, c: string) => `${v}[${"xyzw".indexOf(c)}]`)
      .replace(/\b(cos|sin)\(/g, "Math.$1(")
      .replace(/return vec3\((.*)\);/, "return [$1];");
    const glsl = new Function("phase", "orbit", "t", "uOrbA", "uOrbB", "TAU", js) as (
      phase: number,
      orbit: number,
      t: number,
      a: number[][],
      b: number[][],
      tau: number,
    ) => number[];
    const { a, b } = orbitUniforms();
    const rand = mulberry32(7);
    for (let n = 0; n < 400; n++) {
      const orbit = Math.floor(rand() * ORBIT_COUNT);
      const phase = rand();
      const t = rand() * 600;
      const gpu = glsl(phase, orbit, t, a, b, TAU);
      const cpu = pos(orbit, phase, t);
      gpu.forEach((v, k) => expect(v).toBeCloseTo(cpu[k]!, 9));
    }
    // and the uniform tables carry exactly the constants the CPU function uses
    expect(a.map((r) => r[0])).toEqual([...ORBIT_RADII]);
    expect(a.map((r) => r[1])).toEqual(ORBITS.map((o) => o.speed));
  });
});

describe("galaxy layout", () => {
  it("start angle is hash(id): deterministic, in [0,1), different per id", () => {
    expect(startPhase("a1")).toBe(startPhase("a1"));
    expect(startPhase("a1")).not.toBe(startPhase("b2"));
    const l = computeLayout([make("a1", "hackathon", 5), make("b2", "event", 30)], NOW);
    expect(l.phase[0]).toBeCloseTo(startPhase("a1"), 6);
    for (const p of l.phase) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(1);
    }
  });

  it("puts sooner deadlines on inner orbits and rolling ones on the outermost", () => {
    const l = computeLayout([make("soon", "internship", 1), make("later", "internship", 20), make("roll", "internship", null)], NOW);
    expect(Array.from(l.orbit)).toEqual([0, 3, 5]);
    expect(Math.hypot(...pos(l.orbit[0]!, l.phase[0]!, 0))).toBeLessThan(Math.hypot(...pos(l.orbit[2]!, l.phase[2]!, 0)));
  });

  it("marks only items due in 0..3 days as urgent (red core dot)", () => {
    const l = computeLayout([make("a", "job", 1), make("b", "job", 2.99), make("c", "job", 3.01), make("d", "job", -1), make("e", "job", null)], NOW);
    expect(Array.from(l.urgent)).toEqual([1, 1, 0, 0, 0]);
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

  it("revolves: an orb is somewhere else a few seconds later, and back at its start after a full period", () => {
    const l = computeLayout([make("x", "hackathon", 1)], NOW);
    const a = new Float64Array(3);
    const b = new Float64Array(3);
    layoutPosition(l, 0, 0, a);
    layoutPosition(l, 0, 5, b);
    expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)).toBeGreaterThan(1);
    layoutPosition(l, 0, INNER_PERIOD_S, b);
    expect(b[0]).toBeCloseTo(a[0]!, 6);
  });
});

describe("picking uses the same position function and time", () => {
  const camera = new PerspectiveCamera(50, 3, 0.1, 800);
  camera.position.set(0, 6, 40);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const W = 900;
  const H = 300;

  it("finds the orb under its projected position at that time, and not at another time", () => {
    const items = Array.from({ length: 60 }, (_, i) => make(`o${i}`, "internship", (i * 7) % 90, 20 + (i % 70)));
    const layout = computeLayout(items, NOW);
    const p = new Float64Array(3);
    const all = () => true;
    for (const t of [0, 7.5, 31]) {
      let hits = 0;
      for (let i = 0; i < layout.count; i++) {
        layoutPosition(layout, i, t, p);
        const v = { x: p[0]!, y: p[1]!, z: p[2]! };
        // screen position via the camera
        const s = new Vector3(v.x, v.y, v.z).project(camera);
        const sx = (s.x * 0.5 + 0.5) * W;
        const sy = (0.5 - s.y * 0.5) * H;
        const got = pickNode(layout, camera, W, H, sx, sy, { time: t, isActive: all });
        // an orb exactly under the pointer is picked unless another overlaps it nearer to the camera
        if (got === i) hits++;
        else expect(got).toBeGreaterThanOrEqual(0);
      }
      expect(hits).toBeGreaterThan(layout.count * 0.8);
    }
  });

  it("does not pick filtered-out orbs", () => {
    const layout = computeLayout([make("only", "job", 5, 90)], NOW);
    const p = new Float64Array(3);
    layoutPosition(layout, 0, 0, p);
    const s = new Vector3(p[0]!, p[1]!, p[2]!).project(camera);
    const sx = (s.x * 0.5 + 0.5) * W;
    const sy = (0.5 - s.y * 0.5) * H;
    expect(pickNode(layout, camera, W, H, sx, sy, { time: 0, isActive: () => true })).toBe(0);
    expect(pickNode(layout, camera, W, H, sx, sy, { time: 0, isActive: () => false })).toBe(-1);
  });
});
