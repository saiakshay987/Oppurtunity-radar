// Public component (owner: 3D agent). Light wrapper: the heavy three.js scene is lazy-loaded
// from ./GalaxyCanvas, so importing "@/three" never pulls three into the main bundle by itself.
// Degrades to a dot-grid 2D scatter (same glyphs, same look) when WebGL2 is missing or the scene throws.
import { LocateFixed } from "lucide-react";
import { Suspense, lazy, useMemo, useRef, useState } from "react";
import { GalaxyErrorBoundary } from "./ErrorBoundary";
import { FONT_MONO } from "./constants";
import { GALAXY_BACKDROP, GalaxyFallback } from "./GalaxyFallback";
import { isWebGLAvailable, useOnScreen, usePageVisible, usePrefersReducedMotion } from "./env";
import type { OpportunityGalaxyProps } from "./types";

const GalaxyCanvas = lazy(() => import("./GalaxyCanvas"));

export function OpportunityGalaxy(props: OpportunityGalaxyProps) {
  const root = useRef<HTMLDivElement>(null);
  const hasWebGL = useMemo(isWebGLAvailable, []);
  const [failed, setFailed] = useState(false);
  const [resetToken, setResetToken] = useState(0);
  const reducedMotion = usePrefersReducedMotion();
  const pageVisible = usePageVisible();
  const onScreen = useOnScreen(root);

  const use3D = hasWebGL && !failed;

  return (
    <div
      ref={root}
      className="relative h-full min-h-64 w-full overflow-hidden border border-[#333]"
      style={{ background: GALAXY_BACKDROP }}
    >
      {use3D ? (
        <GalaxyErrorBoundary onError={() => setFailed(true)}>
          <Suspense fallback={<div aria-hidden className="absolute inset-0" style={{ background: GALAXY_BACKDROP }} />}>
            <GalaxyCanvas {...props} reducedMotion={reducedMotion} active={pageVisible && onScreen} resetToken={resetToken} />
          </Suspense>
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(ellipse at center, transparent 58%, rgb(0 0 0 / .7) 100%)" }}
          />
          <button
            type="button"
            onClick={() => setResetToken((n) => n + 1)}
            title="Reset view (or double-click empty space)"
            aria-label="Reset view"
            className="absolute right-3 top-3 grid h-8 w-8 place-items-center border border-[#666] bg-black text-white hover:bg-white hover:text-black"
            style={{ borderRadius: 0, fontFamily: FONT_MONO }}
          >
            <LocateFixed size={15} strokeWidth={1.5} />
          </button>
        </GalaxyErrorBoundary>
      ) : (
        <GalaxyFallback {...props} note={hasWebGL ? "3D view failed to start - showing 2D map" : "WebGL unavailable - showing 2D map"} />
      )}
    </div>
  );
}

export default OpportunityGalaxy;
