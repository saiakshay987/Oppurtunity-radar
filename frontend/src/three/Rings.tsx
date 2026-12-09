// Orbit guides for the three tilted rings, as single-pixel dots (owner: 3D agent):
//  - dotted orbit lines at the inner / outer edge of the deadline range and the middle of the rolling band
//  - dashed pixel circles at GUIDE_DAYS (3 / 14 / 45 days)
import { useEffect, useMemo } from "react";
import { BufferGeometry, Float32BufferAttribute, ShaderMaterial } from "three";
import { FOG_DENSITY, GUIDE_DAYS, GUIDE_LUM, ORBIT_LUM, R_MAX, R_MIN, R_ROLLING_MIN, R_ROLLING_SPAN, RINGS } from "./constants";
import { radiusForDays } from "./layout";
import { ORBIT_FRAG, ORBIT_VERT } from "./shaders";

/** World-space gap between dots of a dotted orbit (~3 art pixels at the default camera). */
const DOT_GAP = 0.75;
/** Dashed guides: world spacing between samples, dash and gap length in samples (~4 px on, ~4 px off). */
const DASH_STEP = 0.3;
const DASH_ON = 3;
const DASH_OFF = 3;

export function buildOrbitPoints(): { positions: Float32Array; lum: Float32Array } {
  const pos: number[] = [];
  const lum: number[] = [];
  const push = (r: number, a: number, l: number) => {
    pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    lum.push(l);
  };
  const dotted = (r: number) => {
    const n = Math.max(12, Math.round((2 * Math.PI * r) / DOT_GAP));
    for (let i = 0; i < n; i++) push(r, (i / n) * Math.PI * 2, ORBIT_LUM);
  };
  const dashed = (r: number) => {
    const n = Math.max(DASH_ON + DASH_OFF, Math.round((2 * Math.PI * r) / DASH_STEP));
    const period = DASH_ON + DASH_OFF;
    for (let i = 0; i < n; i++) if (i % period < DASH_ON) push(r, (i / n) * Math.PI * 2, GUIDE_LUM);
  };
  dotted(R_MIN);
  dotted(R_MAX);
  dotted(R_ROLLING_MIN + R_ROLLING_SPAN / 2);
  for (const d of GUIDE_DAYS) dashed(radiusForDays(d));
  return { positions: new Float32Array(pos), lum: new Float32Array(lum) };
}

export function Rings() {
  const geometry = useMemo(() => {
    const { positions, lum } = buildOrbitPoints();
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(positions, 3));
    g.setAttribute("aLum", new Float32BufferAttribute(lum, 1));
    return g;
  }, []);
  const material = useMemo(
    () => new ShaderMaterial({ vertexShader: ORBIT_VERT, fragmentShader: ORBIT_FRAG, uniforms: { uFogDensity: { value: FOG_DENSITY } } }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  return (
    <>
      {RINGS.map((ring) => (
        <group key={ring.key} rotation={[ring.tilt[0], ring.tilt[1], ring.tilt[2]]}>
          <points geometry={geometry} material={material} frustumCulled={false} renderOrder={-1} />
        </group>
      ))}
    </>
  );
}
