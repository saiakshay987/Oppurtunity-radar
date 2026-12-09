import type { OppType } from "@/api/types";
import { TYPE_ICON, TYPE_LABEL, TYPE_STYLE } from "@/lib/meta";

export function TypeChip({ type, className = "" }: { type: OppType; className?: string }) {
  const Icon = TYPE_ICON[type];
  const s = TYPE_STYLE[type];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.text} ${s.bg} ${s.border} ${className}`}
    >
      <Icon className="size-3" aria-hidden />
      {TYPE_LABEL[type]}
    </span>
  );
}
