// Public component (owner: FINAL-UI agent). Light wrapper: the heavy three.js scene is lazy-loaded from ./GalaxyCanvas,
// so importing "@/three" never pulls three into the main bundle by itself.
// Degrades to an SVG orrery (same orbits, same orbs) when WebGL2 is missing or the scene throws.
import { LocateFixed } from "lucide-react";
import { Suspense, lazy, useMemo, useRef, useState } from "react";
import { GalaxyErrorBoundary } from "./ErrorBoundary";
import { COLORS, FONT_MONO } from "./constants";
import { GALAXY_BACKDROP, GalaxyFallback } from "./GalaxyFallback";
import { isWebGLAvailable, useOnScreen, usePageVisible, usePrefersReducedMotion } from "./env";
import { selectGalaxyItems } from "./select";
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

  // Only the top GALAXY_TOP by score plus anything due within a week (max GALAXY_MAX) is drawn, so orbs stay individually visible.
  const shown = useMemo(() => selectGalaxyItems(props.items), [props.items]);

  const use3D = hasWebGL && !failed;

  return (
    <div ref={root} className="relative h-full min-h-64 w-full overflow-hidden border border-[#3a3a3a]" style={{ background: GALAXY_BACKDROP }}>
      {use3D ? (
        <GalaxyErrorBoundary onError={() => setFailed(true)}>
          <Suspense fallback={<div aria-hidden className="absolute inset-0" style={{ background: GALAXY_BACKDROP }} />}>
            <GalaxyCanvas
              items={shown}
              selectedId={props.selectedId}
              onSelect={props.onSelect}
              filterType={props.filterType}
              reducedMotion={reducedMotion}
              active={pageVisible && onScreen}
              resetToken={resetToken}
            />
          </Suspense>
          <button
            type="button"
            onClick={() => setResetToken((n) => n + 1)}
            title="Reset view (or double-click empty space)"
            aria-label="Reset view"
            className="absolute right-3 top-3 grid h-8 w-8 place-items-center border bg-[#0a0a0a] text-[#e8e8e8] hover:bg-[#e8e8e8] hover:text-[#0a0a0a]"
            style={{ borderRadius: 0, fontFamily: FONT_MONO, borderColor: COLORS.line }}
          >
            <LocateFixed size={15} strokeWidth={1.5} />
          </button>
        </GalaxyErrorBoundary>
      ) : (
        <GalaxyFallback
          items={shown}
          selectedId={props.selectedId}
          onSelect={props.onSelect}
          filterType={props.filterType}
          note={hasWebGL ? "3D view failed to start - showing 2D map" : "WebGL unavailable - showing 2D map"}
        />
      )}
    </div>
  );
}

export default OpportunityGalaxy;
