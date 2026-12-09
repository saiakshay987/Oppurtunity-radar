import { motion, useReducedMotion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { CountUp } from "./ui/CountUp";

export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  to,
  tone,
  loading,
}: {
  label: string;
  value: number | undefined;
  hint: string;
  icon: LucideIcon;
  to: string;
  tone: string; // tailwind text colour class
  loading?: boolean;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div whileHover={reduce ? undefined : { y: -2 }} transition={{ duration: 0.15 }}>
      <Link
        to={to}
        className="glass group relative flex h-full flex-col gap-2 overflow-hidden rounded-2xl p-4 transition-colors hover:border-line-strong"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium tracking-wide text-fg-muted uppercase">{label}</span>
          <Icon className={`size-4 ${tone}`} aria-hidden />
        </div>
        <div className="text-3xl leading-none font-semibold">
          {loading || value === undefined ? <span className="skeleton block h-8 w-14 rounded" aria-label="Loading" /> : <CountUp value={value} />}
        </div>
        <p className="text-xs text-fg-subtle">{hint}</p>
        <span aria-hidden className={`absolute -right-6 -bottom-6 size-20 rounded-full opacity-10 blur-2xl ${tone.replace("text-", "bg-")}`} />
      </Link>
    </motion.div>
  );
}
