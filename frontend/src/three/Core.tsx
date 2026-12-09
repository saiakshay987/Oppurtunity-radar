// The profile "core": a dithered, pulsing sphere ringed by dotted orbits (owner: 3D agent).
// Everything is drawn in one billboard quad's fragment shader; the dither comes from the post pass.
import { useEffect, useMemo } from "react";
import { PlaneGeometry, ShaderMaterial } from "three";
import { CORE_DRAW_RADIUS } from "./constants";
import { usePixel } from "./pixelContext";
import { CORE_FRAG, CORE_VERT } from "./shaders";

export function Core() {
  const shared = usePixel();
  const { material, quad } = useMemo(
    () => ({
      material: new ShaderMaterial({
        vertexShader: CORE_VERT,
        fragmentShader: CORE_FRAG,
        uniforms: { uRes: shared.uRes, uTime: shared.uTime, uRadiusWorld: { value: CORE_DRAW_RADIUS } },
      }),
      quad: new PlaneGeometry(2, 2),
    }),
    [shared],
  );

  useEffect(
    () => () => {
      material.dispose();
      quad.dispose();
    },
    [material, quad],
  );

  return <mesh geometry={quad} material={material} frustumCulled={false} renderOrder={0} />;
}
