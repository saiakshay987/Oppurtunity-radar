import { useId, type CSSProperties } from "react";

/** Circular 0-100 match score with a violet -> cyan arc.
 *  The arc draws in with a CSS keyframe (no JS per frame; the global reduced-motion rule makes it instant)
 *  and later score changes ease via a CSS transition. */
export function MatchRing({ score, size = 44, stroke = 4 }: { score: number; size?: number; stroke?: number }) {
  const gid = useId();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score)) / 100;
  const dim = score < 40;
  const offset = c * (1 - pct);
  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Match score ${score} out of 100`}
      title={`Match score ${score}/100`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={dim ? "#6b7280" : "#8b5cf6"} />
            <stop offset="100%" stopColor={dim ? "#9ca3af" : "#22d3ee"} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(255 255 255 / .09)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${gid})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className="match-arc"
          style={{ "--ring-c": c, "--ring-o": offset } as CSSProperties}
        />
      </svg>
      <span
        className="tabular absolute inset-0 grid place-items-center font-semibold text-fg"
        style={{ fontSize: size * 0.3 }}
        aria-hidden
      >
        {score}
      </span>
    </div>
  );
}
