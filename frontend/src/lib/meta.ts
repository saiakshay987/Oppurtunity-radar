import { Briefcase, CalendarDays, GraduationCap, Trophy, type LucideIcon } from "lucide-react";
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

export const TYPE_ICON: Record<OppType, LucideIcon> = {
  hackathon: Trophy,
  internship: GraduationCap,
  job: Briefcase,
  event: CalendarDays,
};

// Tailwind needs full static class names, so every variant is spelled out.
export const TYPE_STYLE: Record<OppType, { text: string; bg: string; border: string; dot: string; ring: string }> = {
  hackathon: {
    text: "text-hackathon",
    bg: "bg-hackathon/12",
    border: "border-hackathon/30",
    dot: "bg-hackathon",
    ring: "ring-hackathon/40",
  },
  internship: {
    text: "text-internship",
    bg: "bg-internship/12",
    border: "border-internship/30",
    dot: "bg-internship",
    ring: "ring-internship/40",
  },
  job: { text: "text-job", bg: "bg-job/12", border: "border-job/30", dot: "bg-job", ring: "ring-job/40" },
  event: { text: "text-event", bg: "bg-event/12", border: "border-event/30", dot: "bg-event", ring: "ring-event/40" },
};

export const DEADLINE_STYLE: Record<DeadlineLevel, { text: string; bg: string; border: string; dot: string }> = {
  urgent: {
    text: "text-deadline-urgent",
    bg: "bg-deadline-urgent/12",
    border: "border-deadline-urgent/35",
    dot: "bg-deadline-urgent",
  },
  soon: {
    text: "text-deadline-soon",
    bg: "bg-deadline-soon/12",
    border: "border-deadline-soon/35",
    dot: "bg-deadline-soon",
  },
  ok: { text: "text-deadline-ok", bg: "bg-deadline-ok/12", border: "border-deadline-ok/30", dot: "bg-deadline-ok" },
  rolling: {
    text: "text-fg-muted",
    bg: "bg-white/5",
    border: "border-line",
    dot: "bg-deadline-rolling",
  },
  expired: { text: "text-fg-subtle", bg: "bg-white/4", border: "border-line", dot: "bg-fg-subtle" },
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
export const BOARD_COLUMNS: { status: Status; title: string; hint: string; tone: string }[] = [
  { status: "saved", title: "Saved", hint: "Shortlisted", tone: "bg-fg-muted" },
  { status: "applied", title: "Applied", hint: "Application sent", tone: "bg-job" },
  { status: "oa", title: "Online assessment", hint: "Test / take-home", tone: "bg-hackathon" },
  { status: "interview", title: "Interview", hint: "Talking to humans", tone: "bg-internship" },
  { status: "offer", title: "Offer", hint: "Congratulations", tone: "bg-deadline-ok" },
  { status: "rejected", title: "Rejected", hint: "On to the next", tone: "bg-deadline-urgent" },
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
