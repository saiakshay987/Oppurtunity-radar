// 2D fallback when WebGL is unavailable or the 3D scene throws (owner: FINAL-UI agent).
// An SVG with the same six orbits (same radii) and the same orbs, seen from straight above. Where motion is allowed each
// orbit group rotates with a CSS animation (period ~ 1 / angular speed, so inner orbits are faster); with reduced motion the
// orbs sit at their start angles. Still clickable and honours `filterType`.
import { useMemo } from "react";
import { COLORS, FONT_MONO, ORBIT_COUNT, ORBIT_OPACITY, ORBIT_RADII } from "./constants";
import { TAU, computeLayout, orbitSpeed } from "./layout";
import { usePrefersReducedMotion } from "./env";
import type { OpportunityGalaxyProps } from "./types";

/** Near-black with a faint dot grid. Behind the 3D canvas while it loads, and the fallback backdrop. */
export const GALAXY_BACKDROP = `radial-gradient(rgba(232,232,232,0.07) 1px, transparent 1.4px) 0 0 / 14px 14px, ${COLORS.bg}`;

const VIEW = 100;
const C = VIEW / 2;
const SCALE = (C - 3) / ORBIT_RADII[ORBIT_COUNT - 1]!;

interface Props extends OpportunityGalaxyProps {
  /** Shown as a caption, e.g. "WebGL unavailable". */
  note?: string;
}

export function GalaxyFallback({ items, selectedId, onSelect, filterType, note }: Props) {
  const reduced = usePrefersReducedMotion();
  const layout = useMemo(() => computeLayout(items, Date.now()), [items]);

  const groups = useMemo(() => {
    const out: number[][] = Array.from({ length: ORBIT_COUNT }, () => []);
    for (let i = 0; i < layout.count; i++) out[layout.orbit[i]!]!.push(i);
    return out;
  }, [layout]);

  return (
    <div className="absolute inset-0" style={{ background: GALAXY_BACKDROP }}>
      <svg viewBox={`0 -2 ${VIEW} ${VIEW + 12}`} preserveAspectRatio="xMidYMid meet" className="h-full w-full" role="group" aria-label="Opportunity map (2D fallback)">
        {ORBIT_RADII.map((r, i) => (
          <circle key={i} cx={C} cy={C} r={r * SCALE} fill="none" stroke="#e8e8e8" strokeOpacity={ORBIT_OPACITY[i]} strokeWidth={0.18} />
        ))}
        {/* centre orb: layered halo */}
        <circle cx={C} cy={C} r={7.6} fill="#e8e8e8" fillOpacity={0.05} />
        <circle cx={C} cy={C} r={5.4} fill="#e8e8e8" fillOpacity={0.1} />
        <circle cx={C} cy={C} r={3.6} fill="#e8e8e8" fillOpacity={0.2} />
        <circle cx={C} cy={C} r={2.5} fill="#f2f2f2" />

        {groups.map((idxs, orbit) => (
          <g
            key={orbit}
            className={reduced ? undefined : "galaxy-orbit"}
            style={reduced ? undefined : { animationDuration: `${(TAU / orbitSpeed(ORBIT_RADII[orbit]!)).toFixed(1)}s` }}
          >
            {idxs.map((i) => {
              const it = layout.items[i]!;
              const dim = filterType !== undefined && it.type !== filterType;
              const a = layout.phase[i]! * TAU;
              const x = C + Math.cos(a) * ORBIT_RADII[orbit]! * SCALE;
              const y = C + Math.sin(a) * ORBIT_RADII[orbit]! * SCALE;
              const r = 0.45 + layout.sizes[i]! * 2.1;
              const lum = Math.min(1, layout.brightness[i]!);
              const sel = i === (selectedId ? layout.indexById.get(selectedId) : -1);
              return (
                <g
                  key={it.id}
                  className="galaxy-orb"
                  opacity={dim ? 0.15 : 1}
                  onClick={dim ? undefined : () => onSelect(it.id)}
                  style={{ cursor: dim ? "default" : "pointer" }}
                >
                  <title>{`${it.title} - ${it.org}`}</title>
                  <circle cx={x} cy={y} r={r * 2.4} fill="#e8e8e8" fillOpacity={0.12 * lum} />
                  <circle cx={x} cy={y} r={r} fill="#e8e8e8" fillOpacity={0.35 + 0.65 * lum} />
                  {layout.urgent[i] ? <circle cx={x} cy={y} r={Math.max(0.3, r * 0.42)} fill={COLORS.red} /> : null}
                  {sel ? <circle cx={x} cy={y} r={r * 2.4 + 0.6} fill="none" stroke={COLORS.red} strokeWidth={0.45} className="galaxy-ring" /> : null}
                  <circle cx={x} cy={y} r={Math.max(r * 2.4, 1.8)} fill="transparent" />
                </g>
              );
            })}
          </g>
        ))}
      </svg>
      {note ? (
        <span
          className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap"
          style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.06em", textTransform: "uppercase", color: COLORS.dim }}
        >
          {note}
        </span>
      ) : null}
    </div>
  );
}
