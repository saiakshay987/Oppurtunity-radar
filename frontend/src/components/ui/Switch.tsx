export function Switch({
  checked,
  onChange,
  label,
  className = "",
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`inline-flex h-8 items-center gap-2.5 border px-2.5 text-[11px] font-medium tracking-[0.05em] uppercase hover:bg-fg hover:text-bg ${checked ? "border-fg text-fg" : "border-line-strong text-fg-muted"} ${className}`}
    >
      {/* square track, round knob: red when on (the selected-state dot) */}
      <span aria-hidden className="relative h-4 w-8 shrink-0 border border-current">
        <span className={`absolute top-[2px] size-2 rounded-full ${checked ? "left-[18px] bg-red" : "left-[2px] bg-current"}`} />
      </span>
      {label}
    </button>
  );
}
