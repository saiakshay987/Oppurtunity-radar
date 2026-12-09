// The <Canvas> + post-processing (owner: Agent D). Default export so it can be React.lazy'd.
import { Canvas } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { useCallback, useMemo, useState } from "react";
import type { OppType, OpportunityWithMatch } from "@/api/types";
import { GalaxyScene } from "./GalaxyScene";
import { BG_COLOR, DEFAULT_CAMERA, FOG_DENSITY } from "./constants";
import { computeLayout } from "./layout";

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

/** Quality tiers: 2 = dpr<=1.5 + bloom, 1 = dpr 1 + bloom, 0 = dpr 1, no post-processing. */
type Quality = 0 | 1 | 2;

export default function GalaxyCanvas({ items, selectedId, onSelect, filterType, reducedMotion, active, resetToken }: GalaxyCanvasProps) {
  const [quality, setQuality] = useState<Quality>(2);
  const layout = useMemo(() => computeLayout(items, Date.now()), [items]);
  const onSlow = useCallback(() => setQuality((q) => (q > 0 ? ((q - 1) as Quality) : q)), []);

  // Continuous rendering only while visible and motion is allowed; otherwise render on demand.
  const frameloop = active && !reducedMotion ? "always" : "demand";

  return (
    <Canvas
      className="!absolute inset-0"
      frameloop={frameloop}
      data-galaxy-quality={quality} // diagnostics: 2 = full, 1 = reduced bloom/dpr 1, 0 = no post-processing
      data-galaxy-frameloop={frameloop}
      dpr={quality >= 2 ? [1, 1.5] : 1}
      flat // no tone mapping: colours are authored HDR for bloom
      camera={{ fov: 50, near: 0.1, far: 400, position: [...DEFAULT_CAMERA.position] }}
      gl={{ antialias: false, stencil: false, powerPreference: "high-performance" }}
    >
      <color attach="background" args={[BG_COLOR]} />
      <fogExp2 attach="fog" args={[BG_COLOR, FOG_DENSITY]} />
      <GalaxyScene
        layout={layout}
        selectedId={selectedId}
        onSelect={onSelect}
        filterType={filterType}
        reducedMotion={reducedMotion}
        resetToken={resetToken}
        onSlow={onSlow}
      />
      {quality > 0 ? (
        <EffectComposer multisampling={0} depthBuffer={false}>
          <Bloom mipmapBlur intensity={quality === 2 ? 0.85 : 0.65} luminanceThreshold={0.55} luminanceSmoothing={0.35} radius={0.75} />
        </EffectComposer>
      ) : null}
    </Canvas>
  );
}
