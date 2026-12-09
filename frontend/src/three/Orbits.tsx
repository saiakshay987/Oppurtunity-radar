// The six orbit lines (owner: FINAL-UI agent): thin white LineLoops, ~256 segments, brighter for the inner orbits.
// Vertices come from the same `orbitPointAt` the shader / picking use, so the lines pass exactly through the orbs.
import { useEffect, useMemo } from "react";
import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineLoop } from "three";
import { ORBIT_COUNT, ORBIT_OPACITY, ORBIT_SEGMENTS } from "./constants";
import { TAU, orbitPointAt } from "./layout";

export function buildOrbitVertices(orbit: number, segments = ORBIT_SEGMENTS): Float32Array {
  const v = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i++) orbitPointAt(orbit, (i / segments) * TAU, v, i * 3);
  return v;
}

export function Orbits({ selectedOrbit }: { selectedOrbit: number }) {
  const lines = useMemo(
    () =>
      Array.from({ length: ORBIT_COUNT }, (_, i) => {
        const g = new BufferGeometry();
        g.setAttribute("position", new Float32BufferAttribute(buildOrbitVertices(i), 3));
        const m = new LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: ORBIT_OPACITY[i]!, depthWrite: false });
        const line = new LineLoop(g, m);
        line.frustumCulled = false;
        line.renderOrder = 1;
        return line;
      }),
    [],
  );

  // The orbit of the selected orb is drawn brighter.
  useEffect(() => {
    lines.forEach((l, i) => {
      (l.material as LineBasicMaterial).opacity = Math.min(1, ORBIT_OPACITY[i]! + (i === selectedOrbit ? 0.35 : 0));
    });
  }, [lines, selectedOrbit]);

  useEffect(
    () => () =>
      lines.forEach((l) => {
        l.geometry.dispose();
        (l.material as LineBasicMaterial).dispose();
      }),
    [lines],
  );

  return (
    <>
      {lines.map((l, i) => (
        <primitive key={i} object={l} />
      ))}
    </>
  );
}
