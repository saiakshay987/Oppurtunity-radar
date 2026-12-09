// Billboard ring that marks the selected node (owner: Agent D).
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { AdditiveBlending, Color, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import { approach } from "./anim";
import { TYPE_HEX } from "./constants";
import type { GalaxyLayout } from "./layout";
import { RING_FRAG, RING_VERT } from "./shaders";

interface Props {
  layout: GalaxyLayout;
  selectedIdx: number;
  intro: MutableRefObject<number>;
  reducedMotion: boolean;
}

export function SelectionRing({ layout, selectedIdx, intro, reducedMotion }: Props) {
  const invalidate = useThree((s) => s.invalidate);
  const mesh = useRef<Mesh>(null);
  const geometry = useMemo(() => new PlaneGeometry(2, 2), []);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uScale: { value: 1 }, uColor: { value: new Color("#fff") } },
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

  useEffect(() => {
    invalidate();
  }, [selectedIdx, invalidate]);

  // Last valid index, so the ring can fade out in place when the selection is cleared.
  const last = useRef(-1);

  useFrame((state, delta) => {
    const m = mesh.current;
    if (!m) return;
    if (selectedIdx >= 0 && selectedIdx < layout.count) last.current = selectedIdx;
    const idx = last.current;
    if (idx < 0 || idx >= layout.count) {
      m.visible = false;
      return;
    }
    const goal = selectedIdx >= 0 && intro.current >= 0.999 ? 1 : 0;
    const amt = approach(material.uniforms.uAmt!.value as number, goal, Math.min(delta, 0.1), 9);
    material.uniforms.uAmt!.value = amt;
    material.uniforms.uTime!.value = reducedMotion ? 0 : state.clock.elapsedTime;
    m.visible = amt > 0.003;
    if (!m.visible) return;
    const { positions, sizes, types } = layout;
    m.position.set(positions[idx * 3]!, positions[idx * 3 + 1]!, positions[idx * 3 + 2]!);
    material.uniforms.uScale!.value = sizes[idx]! * 3.6;
    (material.uniforms.uColor!.value as Color).set(TYPE_HEX[types[idx]!] ?? "#fff");
    if (amt !== goal) invalidate(); // only while fading; the idle pulse is driven by the always-on loop
  });

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={2} visible={false} />;
}
