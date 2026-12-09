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
      className={`inline-flex h-8 items-center gap-2 rounded-xl border px-2.5 text-xs font-medium transition-[background-color,border-color,color,transform] active:scale-[0.97] ${checked ? "border-hackathon/40 bg-hackathon/12 text-fg" : "border-line bg-white/3 text-fg-muted hover:text-fg"} ${className}`}
    >
      <span
        aria-hidden
        className={`relative h-4 w-7 rounded-full transition-colors ${checked ? "bg-accent-gradient" : "bg-white/15"}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 size-3 rounded-full bg-white transition-transform ${checked ? "translate-x-3" : ""}`}
        />
      </span>
      {label}
    </button>
  );
}
