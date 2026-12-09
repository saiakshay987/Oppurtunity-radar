import type { ReactNode } from "react";

export interface SegOption<T extends string> {
  value: T;
  label: ReactNode;
  /** accessible name when `label` is an icon/short text */
  title?: string;
}

/** Segmented control (single choice). Buttons with aria-pressed: keyboard friendly, no roving needed.
 *  The selected segment is inverted and carries the red "selected" dot. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className = "",
}: {
  options: SegOption<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`no-scrollbar inline-flex max-w-full overflow-x-auto border border-line-strong ${className}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className="tog inline-flex h-8 shrink-0 items-center gap-1.5 border-r border-line-strong px-3 text-[11px] font-medium tracking-[0.05em] whitespace-nowrap text-fg-muted uppercase last:border-r-0 hover:bg-fg hover:text-bg aria-pressed:pr-4"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
