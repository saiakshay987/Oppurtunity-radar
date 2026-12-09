// Pure layout + orbit maths for the galaxy (owner: FINAL-UI agent). No React, no WebGL: unit-testable.
//
// An orbit is a circle of radius r in the local XY plane, tilted about X and rolled about Z:
//   a   = phase * TAU + speed * t                       (speed = K / sqrt(r), see ORBITS)
//   p   = (r cos a, r sin a, 0)
//   p   = (p.x, p.y * cosT, -p.y * sinT)                (tilt: the lower half of the ellipse is nearer the camera)
//   out = (p.x cosR - p.y sinR, p.x sinR + p.y cosR, p.z)   (roll)
// The vertex shader (shaders.ts NODE_VERT: orbitPos) is a line-by-line transcription of `orbitPosition`, fed with the
// tables from `orbitUniforms()`. Picking, the orbit lines, the camera glide and the 2D fallback all call these functions.
import type { OpportunityWithMatch } from "@/api/types";
import {
  BAND_LIMIT_DAYS,
  BRIGHT_MIN,
  BRIGHT_SPAN,
  INNER_PERIOD_S,
  ORB_MIN,
  ORB_SPAN,
  ORBIT_COUNT,
  ORBIT_RADII,
  ORBIT_ROLL_OFFSET_DEG,
  ORBIT_TILT_OFFSET_DEG,
  SYSTEM_ROLL_DEG,
  SYSTEM_TILT_DEG,
  TYPE_INDEX,
  URGENT_DAYS,
} from "./constants";

export const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export interface OrbitSpec {
  radius: number;
  /** Radians, positive. */
  tilt: number;
  roll: number;
  /** Radians per second of scene time. */
  speed: number;
  cosT: number;
  sinT: number;
  cosR: number;
  sinR: number;
}

/** Angular speed for an orbit of radius r: the innermost orbit takes INNER_PERIOD_S per revolution, others go with 1 / sqrt(r). */
export function orbitSpeed(radius: number): number {
  return (TAU / INNER_PERIOD_S) * Math.sqrt(ORBIT_RADII[0]! / radius);
}

export const ORBITS: readonly OrbitSpec[] = Array.from({ length: ORBIT_COUNT }, (_, i) => {
  const radius = ORBIT_RADII[i]!;
  const tilt = (SYSTEM_TILT_DEG + ORBIT_TILT_OFFSET_DEG[i]!) * DEG;
  const roll = (SYSTEM_ROLL_DEG + ORBIT_ROLL_OFFSET_DEG[i]!) * DEG;
  return { radius, tilt, roll, speed: orbitSpeed(radius), cosT: Math.cos(tilt), sinT: Math.sin(tilt), cosR: Math.cos(roll), sinR: Math.sin(roll) };
});

/** The two uniform tables the node shader reads: A = (radius, speed, cosT, sinT), B = (cosR, sinR). */
export function orbitUniforms(): { a: [number, number, number, number][]; b: [number, number][] } {
  return {
    a: ORBITS.map((o) => [o.radius, o.speed, o.cosT, o.sinT]),
    b: ORBITS.map((o) => [o.cosR, o.sinR]),
  };
}

type Out = { [i: number]: number };

/** Point of orbit `orbit` at angle `angle` (radians), written to out[o..o+2]. */
export function orbitPointAt(orbit: number, angle: number, out: Out, o = 0): void {
  const s = ORBITS[orbit]!;
  const x = s.radius * Math.cos(angle);
  const y = s.radius * Math.sin(angle);
  const y1 = y * s.cosT;
  const z1 = -y * s.sinT;
  out[o] = x * s.cosR - y1 * s.sinR;
  out[o + 1] = x * s.sinR + y1 * s.cosR;
  out[o + 2] = z1;
}

/** Where an orb with start phase `phase` (0..1) is on orbit `orbit` at scene time `t` seconds. THE position function. */
export function orbitPosition(orbit: number, phase: number, t: number, out: Out, o = 0): void {
  orbitPointAt(orbit, phase * TAU + ORBITS[orbit]!.speed * t, out, o);
}

// ---- layout ---------------------------------------------------------------------------------------------------

export interface GalaxyLayout {
  count: number;
  /** Same order as the typed arrays below. */
  items: readonly OpportunityWithMatch[];
  /** Orbit index 0..5 (deadline band). */
  orbit: Uint8Array;
  /** Start angle as a fraction of a turn, hash(id). */
  phase: Float32Array;
  /** Orb radius in world units (match score). */
  sizes: Float32Array;
  /** HDR brightness (match score). */
  brightness: Float32Array;
  /** Index into TYPE_ORDER. */
  types: Uint8Array;
  /** 1 when the deadline is 0..URGENT_DAYS days away (red core dot). */
  urgent: Uint8Array;
  indexById: Map<string, number>;
}

/** FNV-1a 32-bit. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Start angle of an orb, as a fraction of a turn. */
export function startPhase(id: string): number {
  return hashString(id) / 4294967296;
}

/** Orbit index for a deadline that is `days` away (null = rolling). Expired and 60+ days go to the outermost orbit. */
export function bandForDays(days: number | null): number {
  if (days === null || days < 0) return ORBIT_COUNT - 1;
  for (let i = 0; i < BAND_LIMIT_DAYS.length; i++) if (days < BAND_LIMIT_DAYS[i]!) return i;
  return ORBIT_COUNT - 1;
}

export function nodeSize(score: number): number {
  return ORB_MIN + ORB_SPAN * Math.pow(clamp01(score / 100), 1.2);
}

export function nodeBrightness(score: number): number {
  return BRIGHT_MIN + BRIGHT_SPAN * clamp01(score / 100);
}

export function daysUntil(deadline: string | null, now: number): number | null {
  if (!deadline) return null;
  const t = Date.parse(deadline);
  return Number.isNaN(t) ? null : (t - now) / 86_400_000;
}

export function computeLayout(items: readonly OpportunityWithMatch[], now: number): GalaxyLayout {
  const n = items.length;
  const orbit = new Uint8Array(n);
  const phase = new Float32Array(n);
  const sizes = new Float32Array(n);
  const brightness = new Float32Array(n);
  const types = new Uint8Array(n);
  const urgent = new Uint8Array(n);
  const indexById = new Map<string, number>();

  for (let i = 0; i < n; i++) {
    const it = items[i]!;
    indexById.set(it.id, i);
    const days = daysUntil(it.deadline, now);
    orbit[i] = bandForDays(days);
    urgent[i] = days !== null && days >= 0 && days < URGENT_DAYS ? 1 : 0;
    phase[i] = startPhase(it.id);
    const score = Number.isFinite(it.match?.score) ? it.match.score : 0;
    sizes[i] = nodeSize(score);
    brightness[i] = nodeBrightness(score);
    types[i] = TYPE_INDEX[it.type] ?? 0;
  }
  return { count: n, items, orbit, phase, sizes, brightness, types, urgent, indexById };
}

/** Position of orb `i` at scene time `t`. */
export function layoutPosition(layout: GalaxyLayout, i: number, t: number, out: Out, o = 0): void {
  orbitPosition(layout.orbit[i]!, layout.phase[i]!, t, out, o);
}
