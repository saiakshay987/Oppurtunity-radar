// All opportunities as ONE InstancedMesh of glowing billboard sprites (owner: Agent D).
// Per-frame work is a handful of uniform writes; filter / hover / selection never touch the buffers.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, type MutableRefObject } from "react";
import { AdditiveBlending, Color, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial } from "three";
import type { OppType } from "@/api/types";
import { FadeSlots, approach } from "./anim";
import { FOG_DENSITY, INTRO_SECONDS, TYPE_HEX, TYPE_INDEX } from "./constants";
import type { GalaxyLayout } from "./layout";
import { NODE_FRAG, NODE_VERT } from "./shaders";

const nextPow2 = (n: number) => Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, n))));

interface Props {
  layout: GalaxyLayout;
  filterType?: OppType;
  hoverIdx: number;
  selectedIdx: number;
  /** 0..1 intro progress (shared with picking + selection ring). */
  intro: MutableRefObject<number>;
  reducedMotion: boolean;
}

export function Nodes({ layout, filterType, hoverIdx, selectedIdx, intro, reducedMotion }: Props) {
  const invalidate = useThree((s) => s.invalidate);
  const capacity = nextPow2(layout.count);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: NODE_VERT,
        fragmentShader: NODE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uIntro: { value: 0 },
          uHoverA: { value: -1 },
          uHoverAAmt: { value: 0 },
          uHoverB: { value: -1 },
          uHoverBAmt: { value: 0 },
          uSelA: { value: -1 },
          uSelAAmt: { value: 0 },
          uSelB: { value: -1 },
          uSelBAmt: { value: 0 },
          uTypeVis: { value: [1, 1, 1, 1] },
          uColors: { value: TYPE_HEX.map((h) => new Color(h)) },
          uFogDensity: { value: FOG_DENSITY },
          uGain: { value: 1 },
        },
      }),
    [],
  );

  const { mesh, geometry } = useMemo(() => {
    const geo = new PlaneGeometry(2, 2);
    geo.setAttribute("aInfo", new InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    const m = new InstancedMesh(geo, material, capacity);
    m.count = 0;
    m.frustumCulled = false; // positions live in the shader; the CPU bounding sphere would be wrong mid-intro
    m.raycast = () => undefined; // picking is done by projection in GalaxyScene (cheaper + billboard-accurate)
    m.renderOrder = 1;
    return { mesh: m, geometry: geo };
  }, [capacity, material]);

  useEffect(
    () => () => {
      mesh.dispose();
      geometry.dispose();
    },
    [mesh, geometry],
  );
  useEffect(() => () => material.dispose(), [material]);

  // (Re)fill the instance buffers only when the data changes.
  useLayoutEffect(() => {
    const info = geometry.getAttribute("aInfo") as InstancedBufferAttribute;
    const arr = info.array as Float32Array;
    const m = new Matrix4();
    const { positions, sizes, brightness, types, phases, count } = layout;
    for (let i = 0; i < count; i++) {
      const s = sizes[i]!;
      m.makeScale(s, s, s);
      m.setPosition(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
      mesh.setMatrixAt(i, m);
      arr[i * 4] = brightness[i]!;
      arr[i * 4 + 1] = types[i]!;
      arr[i * 4 + 2] = phases[i]!;
      arr[i * 4 + 3] = i;
    }
    mesh.count = count;
    // Additive sprites saturate when dense: scale intensity down as the node count grows.
    material.uniforms.uGain!.value = Math.min(1, Math.max(0.4, Math.sqrt(220 / Math.max(1, count))));
    mesh.instanceMatrix.needsUpdate = true;
    info.needsUpdate = true;
    invalidate();
  }, [layout, mesh, geometry, material, invalidate]);

  // React prop changes don't touch R3F objects, so wake the demand loop explicitly.
  useEffect(() => {
    invalidate();
  }, [filterType, hoverIdx, selectedIdx, invalidate]);

  const hover = useMemo(() => new FadeSlots(), []);
  const sel = useMemo(() => new FadeSlots(), []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const u = material.uniforms;
    let busy = false;

    if (intro.current < 1) {
      intro.current = reducedMotion ? 1 : Math.min(1, intro.current + dt / INTRO_SECONDS);
      busy = true;
    }
    u.uIntro!.value = intro.current;
    u.uTime!.value = reducedMotion ? 0 : state.clock.elapsedTime;

    // Filter: animate per-type visibility (no geometry changes).
    const vis = u.uTypeVis!.value;
    const target = filterType !== undefined ? TYPE_INDEX[filterType] : -1;
    for (let t = 0; t < 4; t++) {
      const goal = target < 0 || target === t ? 1 : 0;
      const cur = vis[t]!;
      if (cur !== goal) {
        vis[t] = reducedMotion ? goal : approach(cur, goal, dt, 7);
        busy = true;
      }
    }

    busy = hover.step(hoverIdx, dt, 14) || busy;
    busy = sel.step(selectedIdx, dt, 8) || busy;
    u.uHoverA!.value = hover.a;
    u.uHoverAAmt!.value = hover.aAmt;
    u.uHoverB!.value = hover.b;
    u.uHoverBAmt!.value = hover.bAmt;
    u.uSelA!.value = sel.a;
    u.uSelAAmt!.value = sel.aAmt;
    u.uSelB!.value = sel.b;
    u.uSelBAmt!.value = sel.bAmt;

    if (busy) invalidate(); // keeps `frameloop="demand"` rendering until the animation settles
  });

  return <primitive object={mesh} />;
}
