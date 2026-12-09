// All opportunities as ONE InstancedMesh of pixel-grid glyph sprites (owner: 3D agent).
// Shape encodes type (diamond / circle / square / triangle), luminance + size encode match score.
// Per-frame work is a handful of uniform writes; filter / hover / selection never touch the buffers.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, type MutableRefObject } from "react";
import { InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial } from "three";
import type { OppType } from "@/api/types";
import { approach } from "./anim";
import {
  DIM_LUM,
  FOG_DENSITY,
  INTRO_SECONDS,
  INTRO_STEPS,
  INTRO_WAVES,
  NODE_DEPTH_MAX,
  NODE_DEPTH_MIN,
  NODE_FLOOR_PX,
  NODE_MAX_PX,
  NODE_MIN_PX,
  NODE_REF_DEPTH,
  NODE_SIZE_MIN,
  NODE_SIZE_SPAN,
  TYPE_INDEX,
  TYPE_SHAPE_IDS,
} from "./constants";
import type { GalaxyLayout } from "./layout";
import { crowdFactor } from "./pixel";
import { usePixel } from "./pixelContext";
import { NODE_FRAG, NODE_VERT } from "./shaders";

const nextPow2 = (n: number) => Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, n))));

interface Props {
  layout: GalaxyLayout;
  filterType?: OppType;
  hoverIdx: number;
  selectedIdx: number;
  /** 0..1 intro progress (shared with picking). */
  intro: MutableRefObject<number>;
  reducedMotion: boolean;
}

export function Nodes({ layout, filterType, hoverIdx, selectedIdx, intro, reducedMotion }: Props) {
  const invalidate = useThree((s) => s.invalidate);
  const shared = usePixel();
  const capacity = nextPow2(layout.count);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: NODE_VERT,
        fragmentShader: NODE_FRAG,
        // Opaque pixel art with a depth buffer: nearer glyphs occlude farther ones, no blending.
        uniforms: {
          uRes: shared.uRes,
          uTime: shared.uTime,
          uIntro: { value: 0 },
          uHover: { value: -1 },
          uSel: { value: -1 },
          uTypeVis: { value: [1, 1, 1, 1] },
          uShapeOf: { value: [...TYPE_SHAPE_IDS] },
          uFogDensity: { value: FOG_DENSITY },
          uCrowd: { value: 1 },
          uWaves: { value: INTRO_WAVES },
          uSteps: { value: INTRO_STEPS },
          uMinPx: { value: NODE_MIN_PX },
          uMaxPx: { value: NODE_MAX_PX },
          uFloorPx: { value: NODE_FLOOR_PX },
          uRefDepth: { value: NODE_REF_DEPTH },
          uDepthMin: { value: NODE_DEPTH_MIN },
          uDepthMax: { value: NODE_DEPTH_MAX },
          uSizeMin: { value: NODE_SIZE_MIN },
          uSizeSpan: { value: NODE_SIZE_SPAN },
          uDimLum: { value: DIM_LUM },
        },
      }),
    [shared],
  );

  const { mesh, geometry } = useMemo(() => {
    const geo = new PlaneGeometry(2, 2);
    geo.setAttribute("aInfo", new InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    geo.setAttribute("aFlag", new InstancedBufferAttribute(new Float32Array(capacity), 1));
    const m = new InstancedMesh(geo, material, capacity);
    m.count = 0;
    m.frustumCulled = false; // positions live in the shader; the CPU bounding sphere would be wrong mid-intro
    m.raycast = () => undefined; // picking is done by projection in GalaxyScene (cheaper + sprite-accurate)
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
    const flag = geometry.getAttribute("aFlag") as InstancedBufferAttribute;
    const arr = info.array as Float32Array;
    const m = new Matrix4();
    const { positions, sizes, brightness, types, urgent, phases, count } = layout;
    for (let i = 0; i < count; i++) {
      const s = sizes[i]!;
      m.makeScale(s, s, s);
      m.setPosition(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
      mesh.setMatrixAt(i, m);
      arr[i * 4] = brightness[i]!;
      arr[i * 4 + 1] = types[i]!;
      arr[i * 4 + 2] = phases[i]!;
      arr[i * 4 + 3] = i;
      (flag.array as Float32Array)[i] = urgent[i]!;
    }
    mesh.count = count;
    material.uniforms.uCrowd!.value = crowdFactor(count);
    mesh.instanceMatrix.needsUpdate = true;
    info.needsUpdate = true;
    flag.needsUpdate = true;
    invalidate();
  }, [layout, mesh, geometry, material, invalidate]);

  // React prop changes don't touch R3F objects, so wake the demand loop explicitly.
  useEffect(() => {
    invalidate();
  }, [filterType, hoverIdx, selectedIdx, invalidate]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const u = material.uniforms;
    let busy = false;

    if (intro.current < 1) {
      intro.current = reducedMotion ? 1 : Math.min(1, intro.current + dt / INTRO_SECONDS);
      busy = true;
    }
    u.uIntro!.value = intro.current;

    // Filter: animate per-type visibility (the shader quantises it into steps; no geometry changes).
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

    // Hover / selection are instant (an inverted block / a blinking ring), not faded.
    u.uHover!.value = hoverIdx;
    u.uSel!.value = selectedIdx;

    if (busy) invalidate(); // keeps `frameloop="demand"` rendering until the animation settles
  });

  return <primitive object={mesh} />;
}
