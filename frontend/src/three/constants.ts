// Shared constants for the galaxy (owner: 3D agent). Nothing-OS look: black, white, one red accent.
// Deliberately does NOT import from lib/theme.ts: the UI re-skin owns that file.
import type { OppType } from "@/api/types";

// ---- palette (hex for DOM/canvas, 0..1 triples are baked into the shaders) --------------------
export const COLORS = {
  bg: "#000000",
  fg: "#ffffff",
  /** Mid grey = the second tone of the dither. */
  mid: "#7a7a7a",
  dim: "#999999",
  line: "#333333",
  /** Signal red: selected node, urgent (< 3 days) centre dot, nothing else. */
  red: "#D71921",
} as const;
export const FONT_MONO = '"Space Mono", "JetBrains Mono", ui-monospace, "Cascadia Code", Consolas, monospace';
/** Dot-matrix display face. Falls back to mono when Doto has not been loaded. */
export const FONT_DOT = `"Doto", ${FONT_MONO}`;

// ---- pixel pass ----------------------------------------------------------------------------------
/** CSS pixels per art pixel at full quality (render target = canvas / PIXEL_SIZE). */
export const PIXEL_SIZE = 3;
/** The render target is never narrower than this many art pixels. */
export const MIN_RT_WIDTH = 160;
/** Quality tier 1 makes every art pixel this much bigger (smaller render target). */
export const TIER1_PIXEL_SCALE = 1.6;
/** Second dither tone (mid grey) on/off. */
export const TWO_TONE = true;
/** Round the art pixels into dots when each one is at least this many device pixels wide. */
export const DOT_MASK_MIN_CELL = 3;
export const DOT_RADIUS = 0.46;

// ---- shapes ---------------------------------------------------------------------------------------
export type Shape = "diamond" | "circle" | "square" | "triangle";
/** Order matches the `uShapeOf` shader array ids. */
export const SHAPE_ORDER: readonly Shape[] = ["diamond", "circle", "square", "triangle"];
export const SHAPE_ID: Record<Shape, number> = { diamond: 0, circle: 1, square: 2, triangle: 3 };

/** Order matches the `uTypeVis` shader array. */
export const TYPE_ORDER: readonly OppType[] = ["hackathon", "internship", "job", "event"];
export const TYPE_INDEX: Record<OppType, number> = { hackathon: 0, internship: 1, job: 2, event: 3 };
/** Shape instead of colour: the one place that decides which glyph a type gets. */
export const TYPE_SHAPE: Record<OppType, Shape> = { hackathon: "diamond", internship: "circle", job: "square", event: "triangle" };
export const TYPE_SHAPE_IDS: readonly number[] = TYPE_ORDER.map((t) => SHAPE_ID[TYPE_SHAPE[t]]);
export const TYPE_LABEL: Record<OppType, string> = { hackathon: "Hackathon", internship: "Internship", job: "Job", event: "Event" };

// ---- node sprites (art pixels, measured in the low-res target) -------------------------------------
/** Half-size of the lowest / highest scoring node at the reference depth. */
export const NODE_MIN_PX = 2.8;
export const NODE_MAX_PX = 4.6;
/** Smallest drawn half-extent (before the +0.5 centre pixel): every glyph is at least 5x5. */
export const NODE_FLOOR_PX = 2;
/** Camera depth at which nodes have their nominal size; nearer = bigger, farther = smaller. */
export const NODE_REF_DEPTH = 42;
/** Perspective factor = sqrt(REF / depth), clamped to this range. */
export const NODE_DEPTH_MIN = 0.8;
export const NODE_DEPTH_MAX = 2.0;
/** Nodes closing in fewer days than this get a red centre dot. */
export const URGENT_DAYS = 3;
/** Width of the sprite size encoding in world units (see layout.nodeSize). */
export const NODE_SIZE_MIN = 0.16;
export const NODE_SIZE_SPAN = 0.34;
/** Luminance of a node that is filtered out. */
export const DIM_LUM = 0.14;
export const FOG_DENSITY = 0.008;

export interface RingSpec {
  key: "hackathon" | "work" | "event";
  /** Euler XYZ tilt of the ring plane, radians. */
  tilt: readonly [number, number, number];
}

/** Three tilted orbital rings: hackathons, internships + jobs, events. */
export const RINGS: readonly RingSpec[] = [
  { key: "hackathon", tilt: [0.38, 0, 0.15] },
  { key: "work", tilt: [-0.32, 0, -0.42] },
  { key: "event", tilt: [0.2, 0, 0.95] },
];

export const RING_OF_TYPE: Record<OppType, number> = { hackathon: 0, internship: 1, job: 1, event: 2 };

// Orbit radius encodes deadline urgency: sooner = closer to the core, rolling = outer band.
export const CORE_RADIUS = 1.7;
/** The drawn core is a little bigger than CORE_RADIUS so it reads at pixel resolution. */
export const CORE_DRAW_RADIUS = 2.9;
export const R_MIN = 4.2;
export const R_MAX = 15;
export const HORIZON_DAYS = 60;
export const R_ROLLING_MIN = 17.5;
export const R_ROLLING_SPAN = 3.2;
/** Deadlines (days) at which dashed guide circles are drawn on every ring. */
export const GUIDE_DAYS = [3, 14, 45] as const;
/** Luminance (0..1, before the dither) of the dotted orbit lines and the dashed guides. */
export const ORBIT_LUM = 0.5;
export const GUIDE_LUM = 0.62;
export const STAR_COUNT = 520;

export const DEFAULT_CAMERA = {
  position: [0, 17, 40] as const,
  target: [0, 0, 0] as const,
  introPosition: [0, 32, 80] as const,
};
export const MIN_DISTANCE = 5;
export const MAX_DISTANCE = 95;

export const INTRO_SECONDS = 2.2;
/** Intro: nodes jump out of the core in this many radial waves, each in INTRO_STEPS steps. */
export const INTRO_WAVES = 6;
export const INTRO_STEPS = 4;
