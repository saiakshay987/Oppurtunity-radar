// Sparse, tiny, mostly static grey stars; a few twinkle slowly (owner: FINAL-UI agent).
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { BufferGeometry, Float32BufferAttribute, ShaderMaterial } from "three";
import { STAR_COUNT } from "./constants";
import { mulberry32 } from "./layout";
import { STAR_FRAG, STAR_VERT } from "./shaders";
import { useSim } from "./sim";

export function Starfield() {
  const sim = useSim();
  const dpr = useThree((s) => s.viewport.dpr);

  const geometry = useMemo(() => {
    const rand = mulberry32(0x5eed);
    const pos = new Float32Array(STAR_COUNT * 3);
    const seed = new Float32Array(STAR_COUNT);
    for (let i = 0; i < STAR_COUNT; i++) {
      // uniform direction on a sphere, radius 130..200 (well beyond the orbits, inside the far plane)
      const u = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const r = 130 + rand() * 70;
      pos[i * 3] = Math.cos(a) * s * r;
      pos[i * 3 + 1] = u * r;
      pos[i * 3 + 2] = Math.sin(a) * s * r;
      seed[i] = rand();
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new Float32BufferAttribute(seed, 1));
    return g;
  }, []);

  const material = useMemo(
    () => new ShaderMaterial({ vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, uniforms: { uClock: sim.uClock, uPx: { value: 1.5 } } }),
    [sim],
  );
  useEffect(() => {
    material.uniforms.uPx!.value = Math.max(1.5, 1.2 * dpr);
  }, [material, dpr]);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={-2} />;
}
