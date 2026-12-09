import { ChevronDown } from "lucide-react";
import type { Status } from "@/api/types";
import { STATUSES } from "@/api/types";
import { STATUS_LABEL } from "@/lib/meta";

/** Native select (best a11y + mobile UX), styled square. Shows the current status as plain text. */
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
        className={`peer h-8 max-w-[10.5rem] cursor-pointer appearance-none border border-line-strong bg-bg pr-7 pl-2.5 text-[11px] font-medium tracking-[0.05em] uppercase hover:bg-fg hover:text-bg ${value === "new" || value === "hidden" ? "text-fg-subtle hover:text-bg" : "text-fg"}`}
      >
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABEL[s]}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 size-3.5 text-fg peer-hover:text-bg" aria-hidden />
    </label>
  );
}
