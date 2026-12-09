// The <Canvas> (owner: FINAL-UI agent). Default export so it can be React.lazy'd.
//
// Quality tiers (checked by two 1.5 s windows under 38 fps; it never steps back up):
//   2 = Bloom (subtle) + dpr up to 1.5
//   1 = Bloom off, the orbs / halo draw extra additive glow instead, dpr 1
//   0 = static: render on demand only, no motion, no drift, no pulse
import { Canvas } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { useCallback, useMemo, useState } from "react";
import { Color } from "three";
import type { OppType, OpportunityWithMatch } from "@/api/types";
import { GalaxyScene } from "./GalaxyScene";
import { COLORS, FOV } from "./constants";
import { computeLayout } from "./layout";
import { SimContext, createSim } from "./sim";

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

type Quality = 0 | 1 | 2;

/** Dev builds only: `?galaxyq=0|1|2` pins the quality tier (screenshots / profiling). Tree-shaken from production. */
function pinnedQuality(): Quality | undefined {
  if (!import.meta.env.DEV || typeof location === "undefined") return undefined;
  const v = new URLSearchParams(location.search).get("galaxyq");
  return v === "0" || v === "1" || v === "2" ? (Number(v) as Quality) : undefined;
}

/** The scene writes raw values (Canvas is `linear`), so the background is given as a raw 0..1 triple, not an sRGB hex. */
const BG = (() => {
  const n = parseInt(COLORS.bg.slice(1), 16);
  return new Color(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
})();

export default function GalaxyCanvas({ items, selectedId, onSelect, filterType, reducedMotion, active, resetToken }: GalaxyCanvasProps) {
  const pinned = useMemo(pinnedQuality, []);
  const [quality, setQuality] = useState<Quality>(pinned ?? 2);
  const layout = useMemo(() => computeLayout(items, Date.now()), [items]);
  const sim = useMemo(createSim, []);
  const onSlow = useCallback(() => {
    if (pinned === undefined) setQuality((q) => (q > 0 ? ((q - 1) as Quality) : q));
  }, [pinned]);

  // "Still" = reduced motion or the lowest tier: static layout, no pulse, instant camera moves.
  const still = reducedMotion || quality === 0;
  // Continuous frames only while visible, motion is allowed and the tab is active; otherwise render on demand.
  const frameloop = active && !still ? "always" : "demand";
  const bloom = quality >= 2;

  return (
    <Canvas
      className="!absolute inset-0"
      frameloop={frameloop}
      data-galaxy-quality={quality} // diagnostics: 2 = bloom, 1 = additive glow only, 0 = static
      data-galaxy-frameloop={frameloop}
      data-galaxy-orbs={layout.count}
      dpr={quality >= 2 ? [1, 1.5] : 1}
      flat // no tone mapping
      linear // values are written raw; nothing is colour-converted
      camera={{ fov: FOV, near: 0.1, far: 800, position: [0, 6, 40] }}
      gl={{ antialias: true, stencil: false, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.info.autoReset = false; // GalaxyScene resets it once per frame so `info.render.calls` is draw calls per frame
      }}
    >
      <color attach="background" args={[BG]} />
      <SimContext.Provider value={sim}>
        <GalaxyScene
          layout={layout}
          selectedId={selectedId}
          onSelect={onSelect}
          filterType={filterType}
          reducedMotion={still}
          glow={bloom ? 1 : 1.35}
          resetToken={resetToken}
          onSlow={onSlow}
        />
      </SimContext.Provider>
      {bloom ? (
        <EffectComposer multisampling={4}>
          <Bloom intensity={0.6} luminanceThreshold={0.78} luminanceSmoothing={0.15} mipmapBlur />
        </EffectComposer>
      ) : null}
    </Canvas>
  );
}
