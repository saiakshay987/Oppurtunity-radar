/** "OPPRADAR" in the dot-matrix font with a small red dot. `vertical` rotates it to read bottom-to-top (the 64 px nav rail). */
export function Wordmark({ vertical = false, className = "" }: { vertical?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${vertical ? "flex-col-reverse" : ""} ${className}`}>
      <span
        className="dm tracking-[0.05em] text-fg"
        style={vertical ? { writingMode: "vertical-rl", transform: "rotate(180deg)" } : undefined}
      >
        OPPRADAR
      </span>
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-red" />
    </span>
  );
}
