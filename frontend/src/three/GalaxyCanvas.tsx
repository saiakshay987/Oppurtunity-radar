// The <Canvas> + the pixel pass (owner: 3D agent). Default export so it can be React.lazy'd.
//
// The scene is rendered into a low-res WebGLRenderTarget (~canvas / PIXEL_SIZE, never < 160 px wide), then a
// fullscreen pass dithers it (Bayer 4x4, black / mid grey / white) and shows it with nearest-neighbour sampling.
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useCallback, useLayoutEffect, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from "three";
import type { OppType, OpportunityWithMatch } from "@/api/types";
import { GalaxyScene } from "./GalaxyScene";
import { COLORS, DEFAULT_CAMERA, DOT_RADIUS, PIXEL_SIZE, TIER1_PIXEL_SCALE, TWO_TONE } from "./constants";
import { computeLayout } from "./layout";
import { computeGrid } from "./pixel";
import { PixelContext, hexToRgb01, type PixelShared } from "./pixelContext";
import { POST_FRAG, POST_VERT } from "./shaders";

export interface GalaxyCanvasProps {
  items: OpportunityWithMatch[];
  selectedId?: string;
  onSelect(id: string): void;
  filterType?: OppType;
  reducedMotion: boolean;
  /** False when the tab is hidden or the canvas is scrolled off-screen -> frameloop="demand". */
  active: boolean;
  resetToken: number;
}

/**
 * Quality tiers (the cheap pixel pass is dropped last):
 *  2 = dithered pixel pass, art pixel = PIXEL_SIZE css px, dpr up to 2
 *  1 = same pass on a smaller render target (art pixel x TIER1_PIXEL_SCALE), dpr 1
 *  0 = static: render on demand only, no idle animation / auto-rotate / blinking
 */
type Quality = 0 | 1 | 2;

const rgb = (hex: string) => new Vector3(...hexToRgb01(hex));

/** Dev builds only: `?galaxyq=0|1|2` pins the quality tier (screenshots / profiling). Tree-shaken from production. */
function pinnedQuality(): Quality | undefined {
  if (!import.meta.env.DEV || typeof location === "undefined") return undefined;
  const v = new URLSearchParams(location.search).get("galaxyq");
  return v === "0" || v === "1" || v === "2" ? (Number(v) as Quality) : undefined;
}

export default function GalaxyCanvas({ items, selectedId, onSelect, filterType, reducedMotion, active, resetToken }: GalaxyCanvasProps) {
  const pinned = useMemo(pinnedQuality, []);
  const [quality, setQuality] = useState<Quality>(pinned ?? 2);
  const layout = useMemo(() => computeLayout(items, Date.now()), [items]);
  const onSlow = useCallback(() => {
    if (pinned === undefined) setQuality((q) => (q > 0 ? ((q - 1) as Quality) : q));
  }, [pinned]);

  // "Still" = reduced motion or the lowest tier: static layout, no blinking, instant camera moves.
  const still = reducedMotion || quality === 0;
  // Continuous rendering only while visible and animating; otherwise render on demand.
  const frameloop = active && !still ? "always" : "demand";

  return (
    <Canvas
      className="!absolute inset-0"
      frameloop={frameloop}
      data-galaxy-quality={quality} // diagnostics: 2 = dither, 1 = smaller render target, 0 = static
      data-galaxy-frameloop={frameloop}
      dpr={quality >= 2 ? [1, 2] : 1}
      flat // no tone mapping
      linear // values are written raw; nothing is colour-converted
      camera={{ fov: 50, near: 0.1, far: 400, position: [...DEFAULT_CAMERA.position] }}
      gl={{ antialias: false, stencil: false, powerPreference: "high-performance" }}
    >
      <color attach="background" args={[COLORS.bg]} />
      <PixelStage quality={quality} still={still}>
        <GalaxyScene
          layout={layout}
          selectedId={selectedId}
          onSelect={onSelect}
          filterType={filterType}
          reducedMotion={still}
          resetToken={resetToken}
          onSlow={onSlow}
        />
      </PixelStage>
    </Canvas>
  );
}

/** Owns the low-res target and the dither pass; provides the pixel grid to the scene via context. */
function PixelStage({ quality, still, children }: { quality: Quality; still: boolean; children: ReactNode }) {
  const gl = useThree((s) => s.gl);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const dpr = useThree((s) => s.viewport.dpr);
  const invalidate = useThree((s) => s.invalidate);
  const [, fail] = useState<unknown>();

  const pixelCss = PIXEL_SIZE * (quality >= 2 ? 1 : TIER1_PIXEL_SCALE);
  const grid = useMemo(() => computeGrid(width, height, dpr, pixelCss), [width, height, dpr, pixelCss]);

  const gridRef = useRef(grid);
  gridRef.current = grid;
  const shared = useMemo<PixelShared>(() => ({ grid: gridRef, uRes: { value: new Vector2(grid.w, grid.h) }, uTime: { value: 0 } }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const target = useMemo(
    () =>
      new WebGLRenderTarget(grid.w, grid.h, {
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        generateMipmaps: false,
        depthBuffer: true,
        stencilBuffer: false,
        type: UnsignedByteType,
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const post = useMemo(() => {
    const material = new ShaderMaterial({
      vertexShader: POST_VERT,
      fragmentShader: POST_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTex: { value: target.texture },
        uRT: { value: new Vector2(grid.w, grid.h) },
        uCell: { value: grid.cell },
        uTwoTone: { value: TWO_TONE ? 1 : 0 },
        uDots: { value: grid.dots ? 1 : 0 },
        uDotRadius: { value: DOT_RADIUS },
        uMid: { value: rgb(COLORS.mid) },
        uRed: { value: rgb(COLORS.red) },
      },
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const scene = new Scene();
    scene.add(quad);
    return { material, quad, scene, camera: new OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      target.dispose();
      post.material.dispose();
      post.quad.geometry.dispose();
    },
    [target, post],
  );

  // Grid changed (resize, dpr or quality tier): resize the target and tell the shaders.
  useLayoutEffect(() => {
    target.setSize(grid.w, grid.h);
    shared.uRes.value.set(grid.w, grid.h);
    const u = post.material.uniforms;
    (u.uRT!.value as Vector2).set(grid.w, grid.h);
    u.uCell!.value = grid.cell;
    u.uDots!.value = grid.dots ? 1 : 0;
    gl.domElement.style.imageRendering = "pixelated";
    gl.domElement.dataset.galaxyRt = `${grid.w}x${grid.h}@${grid.cell}`; // diagnostics
    invalidate();
  }, [grid, target, post, shared, gl, invalidate]);

  // Scene time first (priority -2), so every other frame callback sees a consistent value.
  useFrame((state) => {
    shared.uTime.value = still ? 0 : state.clock.elapsedTime;
  }, -2);

  // Positive priority takes over rendering: scene -> low-res target -> dithered, upscaled to the canvas.
  useFrame((state) => {
    try {
      state.gl.setRenderTarget(target);
      state.gl.render(state.scene, state.camera);
      state.gl.setRenderTarget(null);
      state.gl.render(post.scene, post.camera);
    } catch (e) {
      state.gl.setRenderTarget(null);
      fail(() => {
        throw e; // surfaces in the error boundary -> 2D fallback
      });
    }
  }, 1);

  return <PixelContext.Provider value={shared}>{children}</PixelContext.Provider>;
}
