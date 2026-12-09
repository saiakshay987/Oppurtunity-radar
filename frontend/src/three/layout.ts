// Pure layout maths for the galaxy (owner: 3D agent). No React, no WebGL: unit-testable.
import { Euler, Vector3 } from "three";
import type { OpportunityWithMatch } from "@/api/types";
import {
  HORIZON_DAYS,
  RINGS,
  RING_OF_TYPE,
  R_MAX,
  R_MIN,
  R_ROLLING_MIN,
  R_ROLLING_SPAN,
  TYPE_INDEX,
  URGENT_DAYS,
  NODE_SIZE_MIN,
  NODE_SIZE_SPAN,
} from "./constants";

export interface GalaxyLayout {
  count: number;
  /** Same order as the typed arrays below. */
  items: readonly OpportunityWithMatch[];
  /** xyz per node (world space, ring tilt applied). */
  positions: Float32Array;
  /** Node radius in world units. */
  sizes: Float32Array;
  /** Luminance multiplier (0.32 .. 1.12); the dither pass clamps it to 0..1. */
  brightness: Float32Array;
  /** Index into TYPE_ORDER. */
  types: Uint8Array;
  /** 1 when the deadline is 0..URGENT_DAYS days away (red centre dot). */
  urgent: Uint8Array;
  /** Stable random 0..1 per node. */
  phases: Float32Array;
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

/** Orbit radius for a deadline that is `days` away. Sooner (smaller) = closer to the core. */
export function radiusForDays(days: number): number {
  const f = clamp01(days / HORIZON_DAYS);
  return R_MIN + (R_MAX - R_MIN) * Math.pow(f, 0.6);
}

export function nodeSize(score: number): number {
  const s = clamp01(score / 100);
  return NODE_SIZE_MIN + NODE_SIZE_SPAN * Math.pow(s, 1.4);
}

export function nodeBrightness(score: number): number {
  return 0.32 + 0.8 * clamp01(score / 100);
}

export function daysUntil(deadline: string | null, now: number): number | null {
  if (!deadline) return null;
  const t = Date.parse(deadline);
  return Number.isNaN(t) ? null : (t - now) / 86_400_000;
}

const _v = new Vector3();
const _e = new Euler();

export function computeLayout(items: readonly OpportunityWithMatch[], now: number): GalaxyLayout {
  const n = items.length;
  const positions = new Float32Array(n * 3);
  const sizes = new Float32Array(n);
  const brightness = new Float32Array(n);
  const types = new Uint8Array(n);
  const phases = new Float32Array(n);
  const urgent = new Uint8Array(n);
  const indexById = new Map<string, number>();

  for (let i = 0; i < n; i++) {
    const it = items[i]!;
    indexById.set(it.id, i);
    const rand = mulberry32(hashString(it.id));
    const theta = rand() * Math.PI * 2;
    const rJit = (rand() - 0.5) * 0.7;
    const yRaw = rand() + rand() + rand() - 1.5; // ~gaussian, [-1.5, 1.5]
    phases[i] = rand();

    const days = daysUntil(it.deadline, now);
    urgent[i] = days !== null && days >= 0 && days < URGENT_DAYS ? 1 : 0;
    const r = days === null ? R_ROLLING_MIN + rand() * R_ROLLING_SPAN : Math.max(R_MIN * 0.9, radiusForDays(days) + rJit);
    const thickness = 0.25 + 0.025 * r;
    _v.set(Math.cos(theta) * r, yRaw * 2 * thickness, Math.sin(theta) * r);

    const ring = RINGS[RING_OF_TYPE[it.type]] ?? RINGS[0]!;
    _e.set(ring.tilt[0], ring.tilt[1], ring.tilt[2], "XYZ");
    _v.applyEuler(_e);
    positions[i * 3] = _v.x;
    positions[i * 3 + 1] = _v.y;
    positions[i * 3 + 2] = _v.z;

    const score = Number.isFinite(it.match?.score) ? it.match.score : 0;
    sizes[i] = nodeSize(score);
    brightness[i] = nodeBrightness(score);
    types[i] = TYPE_INDEX[it.type] ?? 0;
  }

  return { count: n, items, positions, sizes, brightness, types, urgent, phases, indexById };
}
