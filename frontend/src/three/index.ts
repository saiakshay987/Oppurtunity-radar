// Public API of the 3D module (owner: 3D agent). Everything else in src/three/ is private.
// OpportunityGalaxy is a thin wrapper; the three.js scene is code-split inside it (React.lazy), so a
// plain import is fine. You can additionally lazy-load the whole module to defer even the wrapper:
//   const OpportunityGalaxy = lazy(() => import("@/three"));            // default export
//   const OpportunityGalaxy = lazy(() => import("@/three").then((m) => ({ default: m.OpportunityGalaxy })));
// TypeGlyph / ShapeGlyph / TYPE_SHAPE are optional extras for legends: pure SVG, no three.js.
import { OpportunityGalaxy } from "./OpportunityGalaxy";

export { OpportunityGalaxy };
export { ShapeGlyph, TypeGlyph } from "./TypeGlyph";
export { TYPE_SHAPE } from "./constants";
export type { Shape } from "./constants";
export { GALAXY_MAX, GALAXY_TOP, selectGalaxyItems } from "./select";
export type { OpportunityGalaxyProps } from "./types";
export default OpportunityGalaxy;
