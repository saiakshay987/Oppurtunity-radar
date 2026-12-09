import type { OppType } from "@/api/types";

/**
 * Per-type hex colours for canvas / 3D consumers. The UI is strictly black and white, so these are neutral
 * greys, distinct enough to tell apart on black (the type is also spelled out as glyph + label in the UI).
 */
export const TYPE_COLORS: Record<OppType, string> = {
  hackathon: "#ffffff",
  internship: "#cccccc",
  job: "#999999",
  event: "#e6e6e6",
};

/** Type shapes: the only visual type signal besides the text label (no colour coding). */
export const TYPE_GLYPH: Record<OppType, string> = {
  hackathon: "◆",
  internship: "●",
  job: "■",
  event: "▲",
};

/** Kept for API compatibility: the UI no longer has a gradient accent. */
export const ACCENT = { from: "#ffffff", to: "#cccccc" } as const;

/** Signal red: urgency, the selected-state dot and errors only. */
export const RED = "#d71921";

export type DeadlineLevel = "urgent" | "soon" | "ok" | "rolling" | "expired";

/** Urgency levels from CLAUDE.md: < 3 days urgent (red fill), < 7 days soon (outline + blinking dot), otherwise ok; no date = rolling. */
export function deadlineLevel(deadline: string | null, now: number = Date.now()): DeadlineLevel {
  if (!deadline) return "rolling";
  const days = (Date.parse(deadline) - now) / 86_400_000;
  if (days < 0) return "expired";
  if (days < 3) return "urgent";
  if (days < 7) return "soon";
  return "ok";
}
