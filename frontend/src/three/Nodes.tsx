// All opportunities as ONE InstancedMesh of billboard quads (owner: FINAL-UI agent).
// Each quad is a glowing white orb that revolves on the orbit of its deadline band. The position is computed in the vertex
// shader from (phase, orbit, uTime), so the per-frame work is a handful of uniform writes: no buffer is re-uploaded to animate.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from "react";
import {
  AddEquation,
  CustomBlending,
  InstancedBufferAttribute,
  InstancedMesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector4,
} from "three";
import type { OppType } from "@/api/types";
import { approach } from "./anim";
import { DIM_LUM, DIM_SIZE, HOVER_GROW, INTRO_SECONDS, TYPE_INDEX } from "./constants";
import { orbitUniforms, type GalaxyLayout } from "./layout";
import { NODE_FRAG, NODE_VERT } from "./shaders";
import { useSim } from "./sim";

const nextPow2 = (n: number) => Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, n))));

interface Props {
  layout: GalaxyLayout;
  filterType?: OppType;
  hoverIdx: number;
  selectedIdx: number;
  /** 0..1 intro progress (shared with picking). */
  intro: MutableRefObject<number>;
  reducedMotion: boolean;
  /** 1 with Bloom, more without (the shader then draws the glow itself). */
  glow: number;
}

export function Nodes({ layout, filterType, hoverIdx, selectedIdx, intro, reducedMotion, glow }: Props) {
  const invalidate = useThree((s) => s.invalidate);
  const sim = useSim();
  const capacity = nextPow2(layout.count);

  const material = useMemo(() => {
    const tables = orbitUniforms();
    return new ShaderMaterial({
      vertexShader: NODE_VERT,
      fragmentShader: NODE_FRAG,
      transparent: true,
      depthWrite: false,
      // premultiplied "over": the glow part has alpha 0 (adds), the disc / ring have alpha 1 (replace)
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      uniforms: {
        uTime: sim.uTime,
        uClock: sim.uClock,
        uCamDist: sim.uCamDist,
        uOrbA: { value: tables.a.map((v) => new Vector4(...v)) },
        uOrbB: { value: tables.b.map((v) => new Vector2(...v)) },
        uIntro: { value: 0 },
        uHover: { value: -1 },
        uHoverK: { value: 0 },
        uSel: { value: -1 },
        uTypeVis: { value: [1, 1, 1, 1] },
        uDimLum: { value: DIM_LUM },
        uDimSize: { value: DIM_SIZE },
        uHoverGrow: { value: HOVER_GROW },
        uGlow: { value: 0.55 * glow },
      },
    });
  }, [sim]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    material.uniforms.uGlow!.value = 0.55 * glow;
    invalidate();
  }, [glow, material, invalidate]);

  const { mesh, geometry } = useMemo(() => {
    const geo = new PlaneGeometry(2, 2);
    geo.setAttribute("aInfo", new InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    geo.setAttribute("aMeta", new InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    const m = new InstancedMesh(geo, material, capacity);
    m.count = 0;
    m.frustumCulled = false; // positions live in the shader; the CPU bounding sphere would be wrong
    m.raycast = () => undefined; // picking is done by projection (picking.ts), with the same position function
    m.renderOrder = 3;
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
    const meta = geometry.getAttribute("aMeta") as InstancedBufferAttribute;
    const a = info.array as Float32Array;
    const b = meta.array as Float32Array;
    const { orbit, phase, sizes, brightness, types, urgent, count } = layout;
    for (let i = 0; i < count; i++) {
      a[i * 4] = phase[i]!;
      a[i * 4 + 1] = orbit[i]!;
      a[i * 4 + 2] = sizes[i]!;
      a[i * 4 + 3] = brightness[i]!;
      b[i * 4] = types[i]!;
      b[i * 4 + 1] = i;
      b[i * 4 + 2] = urgent[i]!;
    }
    mesh.count = count;
    info.needsUpdate = true;
    meta.needsUpdate = true;
    invalidate();
  }, [layout, mesh, geometry, invalidate]);

  // React prop changes don't touch R3F objects, so wake the demand loop explicitly.
  useEffect(() => {
    invalidate();
  }, [filterType, hoverIdx, selectedIdx, invalidate]);

  const hoverShown = useRef(-1);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const u = material.uniforms;
    let busy = false;

    if (intro.current < 1) {
      intro.current = reducedMotion ? 1 : Math.min(1, intro.current + dt / INTRO_SECONDS);
      busy = true;
    }
    u.uIntro!.value = intro.current;

    const vis = u.uTypeVis!.value as number[];
    const target = filterType !== undefined ? TYPE_INDEX[filterType] : -1;
    for (let t = 0; t < 4; t++) {
      const goal = target < 0 || target === t ? 1 : 0;
      const cur = vis[t]!;
      if (cur !== goal) {
        vis[t] = reducedMotion ? goal : approach(cur, goal, dt, 9);
        busy = true;
      }
    }

    // Hover grows the orb smoothly; the previous orb keeps its index until it has shrunk back.
    let k = u.uHoverK!.value as number;
    if (hoverIdx >= 0) {
      if (hoverShown.current !== hoverIdx) {
        hoverShown.current = hoverIdx;
        k = 0;
      }
      k = reducedMotion ? 1 : approach(k, 1, dt, 14);
    } else {
      k = reducedMotion ? 0 : approach(k, 0, dt, 14);
      if (k === 0) hoverShown.current = -1;
    }
    if (k !== (hoverIdx >= 0 ? 1 : 0)) busy = true;
    u.uHoverK!.value = k;
    u.uHover!.value = hoverShown.current;
    u.uSel!.value = selectedIdx;

    if (busy) invalidate(); // keeps `frameloop="demand"` rendering until the animation settles
  });

  return <primitive object={mesh} />;
}
