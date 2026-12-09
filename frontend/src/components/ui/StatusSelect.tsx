import { ChevronDown } from "lucide-react";
import type { Status } from "@/api/types";
import { STATUSES } from "@/api/types";
import { STATUS_LABEL } from "@/lib/meta";

const TONE: Record<Status, string> = {
  new: "text-fg-muted",
  saved: "text-fg",
  applied: "text-job",
  oa: "text-hackathon",
  interview: "text-internship",
  offer: "text-deadline-ok",
  rejected: "text-deadline-urgent",
  hidden: "text-fg-subtle",
};

/** Native select (best a11y + mobile UX) styled to match. */
export function StatusSelect({
  value,
  onChange,
  label,
  className = "",
}: {
  value: Status;
  onChange: (s: Status) => void;
  label: string;
  className?: string;
}) {
  return (
    <label className={`relative inline-flex items-center ${className}`}>
      <span className="sr-only">Status for {label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as Status)}
        className={`h-8 cursor-pointer appearance-none rounded-lg border border-line bg-white/4 pr-7 pl-2.5 text-xs font-medium transition-colors hover:bg-white/8 ${TONE[value]}`}
      >
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABEL[s]}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 size-3.5 text-fg-subtle" aria-hidden />
    </label>
  );
}
