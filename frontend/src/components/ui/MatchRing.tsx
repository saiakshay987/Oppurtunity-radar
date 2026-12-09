const DOTS = 20;

/** Match score 0-100 as dots, number in the dot-matrix font.
 *  Large (>= 40 px): a ring of 20 dots, filled clockwise from the top (score / 5 dots).
 *  Compact (< 40 px): a 10-dot bar (score / 10 dots) with the number beside it.
 *  Dots appear in a stepped reveal (CSS; instant under reduced motion). */
export function MatchRing({ score, size = 44 }: { score: number; size?: number }) {
  const pct = Math.max(0, Math.min(100, score)) / 100;
  const label = `Match score ${score} out of 100`;

  if (size < 40) {
    const lit = Math.round(pct * 10);
    return (
      <div className="flex shrink-0 items-center gap-2" role="img" aria-label={label} title={`Match score ${score}/100`}>
        <span className="flex gap-[3px]" aria-hidden>
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} style={{ "--i": i } as React.CSSProperties} className={`dot-in size-1.5 rounded-full ${i < lit ? "bg-fg" : "bg-line-strong"}`} />
          ))}
        </span>
        <span className="dm min-w-[2ch] text-right text-[16px]" style={{ fontWeight: 900 }} aria-hidden>
          {score}
        </span>
      </div>
    );
  }

  const lit = Math.round(pct * DOTS);
  const r = size / 2 - 3;
  const dotR = Math.max(1.3, size / 29);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label} title={`Match score ${score}/100`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        {Array.from({ length: DOTS }, (_, i) => {
          const a = (i / DOTS) * Math.PI * 2 - Math.PI / 2;
          return (
            <circle
              key={i}
              cx={size / 2 + Math.cos(a) * r}
              cy={size / 2 + Math.sin(a) * r}
              r={dotR}
              className={`dot-in ${i < lit ? "fill-fg" : "fill-line-strong"}`}
              style={{ "--i": i } as React.CSSProperties}
            />
          );
        })}
      </svg>
      <span className="dm absolute inset-0 grid place-items-center text-fg" style={{ fontSize: size * 0.36, fontWeight: 900 }} aria-hidden>
        {score}
      </span>
    </div>
  );
}
