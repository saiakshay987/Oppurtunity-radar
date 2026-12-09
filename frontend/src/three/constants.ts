// Shared constants for the galaxy (owner: Agent D).
import type { OppType } from "@/api/types";
import { TYPE_COLORS } from "@/lib/theme";

export const BG_COLOR = "#07080c";
export const FOG_DENSITY = 0.008;

/** Order matches the `uTypeVis` / `uColors` shader arrays. */
export const TYPE_ORDER: readonly OppType[] = ["hackathon", "internship", "job", "event"];
export const TYPE_INDEX: Record<OppType, number> = { hackathon: 0, internship: 1, job: 2, event: 3 };
export const TYPE_HEX: readonly string[] = TYPE_ORDER.map((t) => TYPE_COLORS[t]);

export interface RingSpec {
  key: "hackathon" | "work" | "event";
  /** Euler XYZ tilt of the ring plane, radians. */
  tilt: readonly [number, number, number];
  /** Guide-line colour. */
  color: string;
}

/** Three tilted orbital rings: hackathons, internships + jobs, events. */
export const RINGS: readonly RingSpec[] = [
  { key: "hackathon", tilt: [0.38, 0, 0.15], color: TYPE_COLORS.hackathon },
  { key: "work", tilt: [-0.32, 0, -0.42], color: TYPE_COLORS.internship },
  { key: "event", tilt: [0.2, 0, 0.95], color: TYPE_COLORS.event },
];

export const RING_OF_TYPE: Record<OppType, number> = { hackathon: 0, internship: 1, job: 1, event: 2 };

// Orbit radius encodes deadline urgency: sooner = closer to the core, rolling = outer band.
export const CORE_RADIUS = 1.7;
export const R_MIN = 4.2;
export const R_MAX = 15;
export const HORIZON_DAYS = 60;
export const R_ROLLING_MIN = 17.5;
export const R_ROLLING_SPAN = 3.2;
/** Deadlines (days) at which faint guide circles are drawn on every ring. */
export const GUIDE_DAYS = [3, 14, 45] as const;

export const DEFAULT_CAMERA = {
  position: [0, 17, 40] as const,
  target: [0, 0, 0] as const,
  introPosition: [0, 32, 80] as const,
};
export const MIN_DISTANCE = 5;
export const MAX_DISTANCE = 95;

export const INTRO_SECONDS = 2.6;
/** Opacity of nodes that are filtered out. */
export const DIM_ALPHA = 0.1;
