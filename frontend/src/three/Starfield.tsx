// Sparse single-pixel star shell; a few stars blink on / off in steps (owner: 3D agent).
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BufferGeometry, Float32BufferAttribute, Group, ShaderMaterial } from "three";
import { STAR_COUNT } from "./constants";
import { mulberry32 } from "./layout";
import { usePixel } from "./pixelContext";
import { STAR_FRAG, STAR_VERT } from "./shaders";

export function Starfield({ reducedMotion }: { reducedMotion: boolean }) {
  const shared = usePixel();
  const group = useRef<Group>(null);

  const geometry = useMemo(() => {
    const rand = mulberry32(0x5eed);
    const pos = new Float32Array(STAR_COUNT * 3);
    const seed = new Float32Array(STAR_COUNT);
    for (let i = 0; i < STAR_COUNT; i++) {
      // uniform direction on a sphere, radius 90..160 (well beyond the nodes)
      const u = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const r = 90 + rand() * 70;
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
    () => new ShaderMaterial({ vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, uniforms: { uTime: shared.uTime } }),
    [shared],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame((_, delta) => {
    if (group.current && !reducedMotion) group.current.rotation.y += Math.min(delta, 0.1) * 0.004;
  });

  return (
    <group ref={group}>
      <points geometry={geometry} material={material} frustumCulled={false} renderOrder={-2} />
    </group>
  );
}
