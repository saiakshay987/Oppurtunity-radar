import type { OppType, Status } from "@/api/types";
import type { DeadlineLevel } from "./theme";

export const TYPE_LABEL: Record<OppType, string> = {
  hackathon: "Hackathon",
  internship: "Internship",
  job: "Job",
  event: "Event",
};

export const TYPE_LABEL_PLURAL: Record<OppType, string> = {
  hackathon: "Hackathons",
  internship: "Internships",
  job: "Jobs",
  event: "Events",
};

/** Deadline badge classes per urgency level. Urgent = red fill + white text, soon = white outline (+ blinking dot),
 *  ok = plain outline, rolling = dotted outline, expired = faint outline. `dot` marks whether a blinking dot is drawn. */
export const DEADLINE_STYLE: Record<DeadlineLevel, { box: string; dot: "none" | "blink" | "solid" }> = {
  urgent: { box: "border-red bg-red text-white", dot: "solid" },
  soon: { box: "border-fg bg-transparent text-fg", dot: "blink" },
  ok: { box: "border-line-strong bg-transparent text-fg", dot: "none" },
  rolling: { box: "border-dotted border-fg-subtle bg-transparent text-fg-muted", dot: "none" },
  expired: { box: "border-line bg-transparent text-fg-subtle", dot: "none" },
};

export const STATUS_LABEL: Record<Status, string> = {
  new: "New",
  saved: "Saved",
  applied: "Applied",
  oa: "Online assessment",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  hidden: "Hidden",
};

export const STATUS_SHORT: Record<Status, string> = {
  new: "New",
  saved: "Saved",
  applied: "Applied",
  oa: "OA",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  hidden: "Hidden",
};

/** Happy-path pipeline shown as the stepper in the detail drawer. */
export const PIPELINE: Status[] = ["new", "saved", "applied", "oa", "interview", "offer"];

/** Kanban columns (CLAUDE.md: Saved → Applied → OA → Interview → Offer / Rejected). */
export const BOARD_COLUMNS: { status: Status; title: string; hint: string }[] = [
  { status: "saved", title: "Saved", hint: "Shortlisted" },
  { status: "applied", title: "Applied", hint: "Application sent" },
  { status: "oa", title: "Online assessment", hint: "Test / take-home" },
  { status: "interview", title: "Interview", hint: "Talking to humans" },
  { status: "offer", title: "Offer", hint: "Congratulations" },
  { status: "rejected", title: "Rejected", hint: "On to the next" },
];

export const BOARD_STATUSES: Status[] = BOARD_COLUMNS.map((c) => c.status);

export const COUNTRY_OPTIONS: { code: string; label: string }[] = [
  { code: "IN", label: "India" },
  { code: "US", label: "United States" },
  { code: "GB", label: "United Kingdom" },
  { code: "CA", label: "Canada" },
  { code: "DE", label: "Germany" },
  { code: "SG", label: "Singapore" },
  { code: "AU", label: "Australia" },
  { code: "AE", label: "UAE" },
  { code: "GLOBAL", label: "Global" },
];
