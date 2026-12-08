// Public API of the 3D module (owner: Agent D). Everything else in src/three/ is private.
// Consumers should lazy-load it so three.js stays out of the main bundle:
//   const OpportunityGalaxy = lazy(() => import("@/three").then((m) => ({ default: m.OpportunityGalaxy })));
export { OpportunityGalaxy } from "./OpportunityGalaxy";
export type { OpportunityGalaxyProps } from "./types";
