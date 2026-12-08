import type { OppType } from "@/api/types";

/** Hex colors per type (match --color-* tokens in styles/index.css). Useful for 3D/canvas. */
export const TYPE_COLORS: Record<OppType, string> = {
  hackathon: "#a78bfa",
  internship: "#22d3ee",
  job: "#60a5fa",
  event: "#fbbf24",
};

export const ACCENT = { from: "#8b5cf6", to: "#22d3ee" } as const;

export type DeadlineLevel = "urgent" | "soon" | "ok" | "rolling" | "expired";

/** Deadline badge rule from CLAUDE.md: red < 3 days, amber < 7, green otherwise, grey rolling. */
export function deadlineLevel(deadline: string | null, now: number = Date.now()): DeadlineLevel {
  if (!deadline) return "rolling";
  const days = (Date.parse(deadline) - now) / 86_400_000;
  if (days < 0) return "expired";
  if (days < 3) return "urgent";
  if (days < 7) return "soon";
  return "ok";
}
