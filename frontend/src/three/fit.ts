// Camera fit (owner: FINAL-UI agent). Pure maths: the smallest camera distance at which every orbit (perspective included:
// the near side of a tilted orbit is magnified) stays inside the canvas with a margin. Camera looks at the origin from
// `elevation` radians above the screen plane.
import { FOV, ORBIT_COUNT, ORBIT_SEGMENTS } from "./constants";
import { TAU, orbitPointAt } from "./layout";

const DEG = Math.PI / 180;

/** Largest |ndc| (x, y) over every orbit when the camera sits `d` away. */
export function orbitExtentNdc(d: number, elevation: number, aspect: number): { x: number; y: number } {
  const s = Math.sin(elevation);
  const c = Math.cos(elevation);
  const tan = Math.tan((FOV / 2) * DEG);
  const p = new Float64Array(3);
  let mx = 0;
  let my = 0;
  for (let o = 0; o < ORBIT_COUNT; o++) {
    for (let i = 0; i < ORBIT_SEGMENTS / 2; i++) {
      orbitPointAt(o, (i / (ORBIT_SEGMENTS / 2)) * TAU, p);
      // camera at (0, d s, d c), forward (0, -s, -c), right (1, 0, 0), up (0, c, -s)
      const ry = p[1]! - d * s;
      const rz = p[2]! - d * c;
      const depth = -(s * ry + c * rz); // rel . forward
      const yc = c * ry - s * rz; // rel . up
      if (depth <= 0.1) return { x: Infinity, y: Infinity };
      mx = Math.max(mx, Math.abs(p[0]!) / (depth * tan * aspect));
      my = Math.max(my, Math.abs(yc) / (depth * tan));
    }
  }
  return { x: mx, y: my };
}

/** Smallest distance (bisection) at which the orbits fit within `fillX` / `fillY` of the half canvas. */
export function fitDistance(width: number, height: number, elevation: number, fillX = 0.94, fillY = 0.8, min = 22, max = 105): number {
  const aspect = Math.max(0.2, width / Math.max(1, height));
  let lo = min;
  let hi = max;
  const fits = (d: number) => {
    const e = orbitExtentNdc(d, elevation, aspect);
    return e.x <= fillX && e.y <= fillY;
  };
  if (fits(lo)) return lo;
  if (!fits(hi)) return hi;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}
