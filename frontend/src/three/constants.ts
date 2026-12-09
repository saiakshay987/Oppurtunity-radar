// Shared constants for the galaxy (owner: FINAL-UI agent). A clean white orrery on near-black:
// one big glowing orb (the profile) in the middle, six tilted orbits by deadline urgency, one glowing orb per
// opportunity revolving on its orbit. Greys and white only; the single red (#D71921) marks urgency and selection.
import type { OppType } from "@/api/types";

// ---- palette -----------------------------------------------------------------------------------------
export const COLORS = {
  /** Near-black scene background (the page behind the canvas is the same colour). */
  bg: "#050505",
  fg: "#e8e8e8",
  dim: "#a0a0a0",
  /** 1px borders inside the galaxy (tooltip, buttons). */
  line: "#3a3a3a",
  panel: "#0a0a0a",
  /** Signal red: selected ring and the < 3 days core dot, nothing else. */
  red: "#D71921",
} as const;
export const FONT_MONO = '"Space Mono", "JetBrains Mono", ui-monospace, "Cascadia Code", Consolas, monospace';
/** Dot-matrix display face. Falls back to mono when Doto has not been loaded. */
export const FONT_DOT = `"Doto Variable", "Doto", ${FONT_MONO}`;

// ---- type -> glyph (only used by the tooltip and legends; the orbs are all circles) ---------------------
export type Shape = "diamond" | "circle" | "square" | "triangle";
export const TYPE_ORDER: readonly OppType[] = ["hackathon", "internship", "job", "event"];
export const TYPE_INDEX: Record<OppType, number> = { hackathon: 0, internship: 1, job: 2, event: 3 };
export const TYPE_SHAPE: Record<OppType, Shape> = { hackathon: "diamond", internship: "circle", job: "square", event: "triangle" };
export const TYPE_LABEL: Record<OppType, string> = { hackathon: "Hackathon", internship: "Internship", job: "Job", event: "Event" };

// ---- orbits ---------------------------------------------------------------------------------------------
/** Deadline bands, innermost first: < 3 d, < 7 d, < 14 d, < 30 d, < 60 d, then rolling / 60+ (outermost). */
export const ORBIT_COUNT = 6;
export const BAND_LIMIT_DAYS = [3, 7, 14, 30, 60] as const;
export const ORBIT_LABELS = ["< 3 days", "< 7 days", "< 14 days", "< 30 days", "< 60 days", "60+ days / rolling"] as const;
/** World-space radius of each orbit. The centre orb's halo (radius HALO_RADIUS) ends before the first one. */
export const ORBIT_RADII: readonly number[] = [6.4, 9.1, 11.9, 14.8, 17.8, 21];
/** Every orbit plane is tilted this far from the screen plane (a circle then reads as an ellipse of aspect cos 60° = 0.5). */
export const SYSTEM_TILT_DEG = 60;
/** Per-orbit deviation from the shared tilt / roll, degrees, so the planes are not parallel and the system reads as 3D. */
export const ORBIT_TILT_OFFSET_DEG: readonly number[] = [-7, 5, -3, 7, -5, 3];
export const SYSTEM_ROLL_DEG = -20;
export const ORBIT_ROLL_OFFSET_DEG: readonly number[] = [-3, 3, -4, 5, 0, -5];
/** Seconds per revolution of the INNERMOST orbit; angular speed goes with 1 / sqrt(radius) (Kepler-ish). */
export const INNER_PERIOD_S = 40;
/** Line opacity per orbit: the inner ones are brighter. */
export const ORBIT_OPACITY: readonly number[] = [0.5, 0.44, 0.38, 0.33, 0.28, 0.25];
export const ORBIT_SEGMENTS = 256;

// ---- orbs -----------------------------------------------------------------------------------------------
/** Orb (disc) radius in world units: lowest / highest scoring. */
export const ORB_MIN = 0.1;
export const ORB_SPAN = 0.2;
export const URGENT_DAYS = 3;
/** Brightness (HDR, 1 = white) of the lowest / highest scoring orb. */
export const BRIGHT_MIN = 0.42;
export const BRIGHT_SPAN = 0.78;
/** Luminance multiplier of an orb that is filtered out, and its size factor. */
export const DIM_LUM = 0.12;
export const DIM_SIZE = 0.72;
export const HOVER_GROW = 0.7;
/** Time scale while an orb is hovered (so it is easy to click) / selected. */
export const HOVER_TIME_SCALE = 0.15;
export const TIME_SCALE_RATE = 5;

// ---- centre orb -----------------------------------------------------------------------------------------
export const CORE_RADIUS = 1.5;
/** Halo sprite radius = 3x the sphere. */
export const HALO_RADIUS = CORE_RADIUS * 3;
export const PULSE_PERIOD_S = 4.6;
export const PULSE_SCALE = 0.06;
export const PULSE_GLOW = 0.1;

// ---- stars + camera ---------------------------------------------------------------------------------------
export const STAR_COUNT = 360;
export const DEFAULT_TARGET = [0, 0, 0] as const;
/** Camera elevation above the screen plane at the overview, degrees. */
export const CAMERA_ELEVATION_DEG = 9;
export const MIN_DISTANCE = 4;
export const MAX_DISTANCE = 110;
export const FOV = 50;
export const INTRO_SECONDS = 2.4;
