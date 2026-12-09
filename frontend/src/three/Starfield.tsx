// Subtle background star shell (owner: Agent D).
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Group, ShaderMaterial } from "three";
import { mulberry32 } from "./layout";
import { STAR_FRAG, STAR_VERT } from "./shaders";

const COUNT = 1800;

export function Starfield({ reducedMotion }: { reducedMotion: boolean }) {
  const dpr = useThree((s) => s.viewport.dpr);
  const group = useRef<Group>(null);

  const geometry = useMemo(() => {
    const rand = mulberry32(0x5eed);
    const pos = new Float32Array(COUNT * 3);
    const seed = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      // uniform direction on a sphere, radius 90..160 (beyond the fog, so fog is disabled on the material)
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
    () =>
      new ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uPR: { value: 1 } },
      }),
    [],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame((state, delta) => {
    material.uniforms.uPR!.value = dpr;
    material.uniforms.uTime!.value = reducedMotion ? 0 : state.clock.elapsedTime;
    if (group.current && !reducedMotion) group.current.rotation.y += Math.min(delta, 0.1) * 0.004;
  });

  return (
    <group ref={group}>
      <points geometry={geometry} material={material} frustumCulled={false} renderOrder={-2} />
    </group>
  );
}
