// Faint guide geometry for the three tilted orbital rings (owner: Agent D).
import { useEffect, useMemo } from "react";
import { BufferGeometry, Float32BufferAttribute, RingGeometry } from "three";
import { GUIDE_DAYS, R_MAX, R_MIN, R_ROLLING_MIN, R_ROLLING_SPAN, RINGS } from "./constants";
import { radiusForDays } from "./layout";

const SEGMENTS = 160;

function circleGeometry(): BufferGeometry {
  const pts = new Float32Array(SEGMENTS * 3);
  for (let i = 0; i < SEGMENTS; i++) {
    const a = (i / SEGMENTS) * Math.PI * 2;
    pts[i * 3] = Math.cos(a);
    pts[i * 3 + 2] = Math.sin(a);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pts, 3));
  return g;
}

export function Rings() {
  const circle = useMemo(circleGeometry, []);
  const band = useMemo(() => {
    const g = new RingGeometry(R_MIN, R_MAX, 128, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  useEffect(
    () => () => {
      circle.dispose();
      band.dispose();
    },
    [circle, band],
  );

  const radii = useMemo(
    () => [...GUIDE_DAYS.map((d) => ({ r: radiusForDays(d), o: 0.13 })), { r: R_ROLLING_MIN + R_ROLLING_SPAN / 2, o: 0.08 }],
    [],
  );

  return (
    <>
      {RINGS.map((ring) => (
        <group key={ring.key} rotation={[ring.tilt[0], ring.tilt[1], ring.tilt[2]]}>
          <mesh geometry={band} renderOrder={-1}>
            <meshBasicMaterial color={ring.color} transparent opacity={0.006} depthWrite={false} side={2} />
          </mesh>
          {radii.map(({ r, o }) => (
            <lineLoop key={r} geometry={circle} scale={[r, r, r]} renderOrder={-1}>
              <lineBasicMaterial color={ring.color} transparent opacity={o} depthWrite={false} />
            </lineLoop>
          ))}
        </group>
      ))}
    </>
  );
}
