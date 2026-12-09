import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { CountUp } from "./ui/CountUp";

/** Stat tile: a big dot-matrix number, a small-caps label. Hover = invert. */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  to,
  loading,
}: {
  label: string;
  value: number | undefined;
  hint: string;
  icon: LucideIcon;
  to: string;
  loading?: boolean;
}) {
  return (
    <Link to={to} className="panel group flex h-full flex-col gap-3 p-4 hover:border-fg hover:bg-fg hover:text-bg">
      <div className="flex items-center justify-between gap-2">
        <span className="caps text-[10.5px] font-medium text-fg-muted group-hover:text-bg">{label}</span>
        <Icon className="size-4 shrink-0" aria-hidden />
      </div>
      <div className="dm min-h-[48px] text-[48px] text-display group-hover:text-bg">
        {loading || value === undefined ? <span className="skeleton block h-12 w-20" aria-label="Loading" /> : <CountUp value={value} />}
      </div>
      <p className="text-[11.5px] text-fg-subtle group-hover:text-bg">{hint}</p>
    </Link>
  );
}
