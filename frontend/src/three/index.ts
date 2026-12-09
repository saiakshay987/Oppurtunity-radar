// Public API of the 3D module (owner: Agent D). Everything else in src/three/ is private.
// OpportunityGalaxy is a thin wrapper; the three.js scene is code-split inside it (React.lazy), so a
// plain import is fine. You can additionally lazy-load the whole module to defer even the wrapper:
//   const OpportunityGalaxy = lazy(() => import("@/three"));            // default export
//   const OpportunityGalaxy = lazy(() => import("@/three").then((m) => ({ default: m.OpportunityGalaxy })));
import { OpportunityGalaxy } from "./OpportunityGalaxy";

export { OpportunityGalaxy };
export type { OpportunityGalaxyProps } from "./types";
export default OpportunityGalaxy;
