// CPU picking by projecting every orb to the screen (owner: FINAL-UI agent).
// Positions come from the SAME pure function the vertex shader transcribes (layout.ts `layoutPosition`), evaluated at the
// SAME scene time that was uploaded as `uTime`, so what you hover is what you see. ~300 orbs = a few thousand multiplies.
import { Matrix4, type Camera } from "three";
import { CORE_RADIUS } from "./constants";
import { layoutPosition, type GalaxyLayout } from "./layout";

const vp = new Matrix4();
const p = new Float32Array(3);

export interface PickOptions {
  /** Scene time (seconds): `sim.time`. */
  time: number;
  /** Whether orbs of a given type index may be picked (filtered-out orbs may not). */
  isActive(typeIdx: number): boolean;
  /** Minimum hit radius in CSS px (touch friendly). */
  minRadiusPx?: number;
}

/**
 * @param px,py pointer position in CSS pixels relative to the canvas
 * @returns orb index or -1
 */
export function pickNode(layout: GalaxyLayout, camera: Camera, width: number, height: number, px: number, py: number, opts: PickOptions): number {
  camera.updateMatrixWorld();
  vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const e = vp.elements;
  const focal = (e[5] ?? 1) * height * 0.5; // pixels per world unit at depth 1
  const minR = opts.minRadiusPx ?? 10;

  // The centre orb hides whatever is behind it.
  const cw = e[15]!;
  const csx = ((e[12]! / cw) * 0.5 + 0.5) * width;
  const csy = (0.5 - (e[13]! / cw) * 0.5) * height;
  const coreR = (CORE_RADIUS * focal) / Math.max(cw, 0.01);

  let best = -1;
  let bestScore = 1; // squared distance in units of the hit radius (< 1 = inside)
  let bestDepth = Infinity;
  for (let i = 0; i < layout.count; i++) {
    if (!opts.isActive(layout.types[i]!)) continue;
    layoutPosition(layout, i, opts.time, p);
    const x = p[0]!;
    const y = p[1]!;
    const z = p[2]!;
    const w = e[3]! * x + e[7]! * y + e[11]! * z + e[15]!;
    if (w <= 0.2) continue; // behind the camera
    const sx = (((e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) / w) * 0.5 + 0.5) * width;
    const sy = (0.5 - ((e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) / w) * 0.5) * height;
    if (w > cw && Math.hypot(sx - csx, sy - csy) < coreR) continue; // behind the centre orb
    const dx = sx - px;
    const dy = sy - py;
    const hit = Math.max(minR, (layout.sizes[i]! * focal) / w + 4);
    const score = (dx * dx + dy * dy) / (hit * hit);
    if (score < bestScore || (score < 1 && score === bestScore && w < bestDepth)) {
      bestScore = score;
      bestDepth = w;
      best = i;
    }
  }
  return best;
}

/** Screen position (CSS px) of a world point, or null when behind the camera. Used by tests and diagnostics. */
export function projectToScreen(camera: Camera, width: number, height: number, x: number, y: number, z: number): [number, number] | null {
  camera.updateMatrixWorld();
  vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const e = vp.elements;
  const w = e[3]! * x + e[7]! * y + e[11]! * z + e[15]!;
  if (w <= 0.01) return null;
  return [(((e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) / w) * 0.5 + 0.5) * width, (0.5 - ((e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) / w) * 0.5) * height];
}
