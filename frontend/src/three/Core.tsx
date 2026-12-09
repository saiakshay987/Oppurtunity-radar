// The profile "core": fresnel + noise sphere with a soft halo (owner: Agent D).
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { AdditiveBlending, Color, PlaneGeometry, ShaderMaterial } from "three";
import { CORE_RADIUS } from "./constants";
import { CORE_FRAG, CORE_VERT, GLOW_FRAG, GLOW_VERT } from "./shaders";

const VIOLET = "#8b5cf6";
const CYAN = "#22d3ee";

export function Core({ reducedMotion }: { reducedMotion: boolean }) {
  const { body, glow, quad } = useMemo(() => {
    const shared = () => ({
      uTime: { value: 0 },
      uPulse: { value: 1 },
      uColorA: { value: new Color(VIOLET) },
      uColorB: { value: new Color(CYAN) },
    });
    return {
      body: new ShaderMaterial({ vertexShader: CORE_VERT, fragmentShader: CORE_FRAG, uniforms: shared() }),
      glow: new ShaderMaterial({
        vertexShader: GLOW_VERT,
        fragmentShader: GLOW_FRAG,
        uniforms: { ...shared(), uScale: { value: CORE_RADIUS * 3.4 } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
      quad: new PlaneGeometry(2, 2),
    };
  }, []);

  useEffect(
    () => () => {
      body.dispose();
      glow.dispose();
      quad.dispose();
    },
    [body, glow, quad],
  );

  useFrame((state) => {
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const pulse = reducedMotion ? 0 : 1;
    for (const m of [body, glow]) {
      m.uniforms.uTime!.value = t;
      m.uniforms.uPulse!.value = pulse;
    }
  });

  return (
    <group>
      <mesh geometry={quad} material={glow} renderOrder={0} frustumCulled={false} />
      <mesh material={body} renderOrder={0}>
        <sphereGeometry args={[CORE_RADIUS, 56, 40]} />
      </mesh>
    </group>
  );
}
