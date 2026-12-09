// The profile orb (owner: FINAL-UI agent): a white sphere with a soft fresnel rim and a layered additive halo of radius
// ~3x the sphere. It pulses on a smooth sine (+/-6 % scale, +/-10 % glow); static when the scene is still.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { AdditiveBlending, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry } from "three";
import { CORE_RADIUS, HALO_RADIUS, PULSE_GLOW, PULSE_PERIOD_S, PULSE_SCALE } from "./constants";
import { TAU } from "./layout";
import { CORE_FRAG, CORE_VERT, HALO_FRAG, HALO_VERT } from "./shaders";
import { useSim } from "./sim";

export function Core({ glow }: { glow: number }) {
  const sim = useSim();

  const parts = useMemo(() => {
    const sphereMat = new ShaderMaterial({
      vertexShader: CORE_VERT,
      fragmentShader: CORE_FRAG,
      uniforms: { uScale: { value: 1 }, uBoost: { value: 1 } },
    });
    const sphere = new Mesh(new SphereGeometry(CORE_RADIUS, 48, 32), sphereMat);
    sphere.frustumCulled = false;
    sphere.renderOrder = 0;

    const haloMat = new ShaderMaterial({
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uRadius: { value: HALO_RADIUS }, uGlow: { value: 1 }, uInner: { value: CORE_RADIUS / HALO_RADIUS } },
    });
    const halo = new Mesh(new PlaneGeometry(2, 2), haloMat);
    halo.frustumCulled = false;
    halo.renderOrder = 2;
    return { sphere, sphereMat, halo, haloMat };
  }, []);

  useEffect(
    () => () => {
      parts.sphere.geometry.dispose();
      parts.sphereMat.dispose();
      parts.halo.geometry.dispose();
      parts.haloMat.dispose();
    },
    [parts],
  );

  useFrame(() => {
    const p = sim.still ? 0 : Math.sin((sim.clock / PULSE_PERIOD_S) * TAU);
    parts.sphereMat.uniforms.uScale!.value = 1 + PULSE_SCALE * p;
    parts.haloMat.uniforms.uGlow!.value = glow * (1 + PULSE_GLOW * p);
  });

  return (
    <>
      <primitive object={parts.sphere} />
      <primitive object={parts.halo} />
    </>
  );
}
