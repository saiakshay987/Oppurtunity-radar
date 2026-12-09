import type { OppType } from "@/api/types";
import { TYPE_LABEL } from "@/lib/meta";
import { TypeGlyph } from "./TypeGlyph";

/** Glyph + text label. No colour: the shape and the word carry the type. */
export function TypeChip({ type, className = "" }: { type: OppType; className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-line-strong px-2.5 py-0.5 text-[10.5px] font-medium tracking-[0.06em] text-fg uppercase ${className}`}
    >
      <TypeGlyph type={type} />
      {TYPE_LABEL[type]}
    </span>
  );
}
