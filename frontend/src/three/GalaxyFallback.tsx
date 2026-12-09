// 2D fallback when WebGL is unavailable or the 3D scene throws (owner: Agent D).
// Gradient backdrop + a static top-down scatter of the same layout, still clickable.
import { useEffect, useMemo, useRef } from "react";
import { DIM_ALPHA, R_ROLLING_MIN, R_ROLLING_SPAN, TYPE_HEX } from "./constants";
import { computeLayout } from "./layout";
import type { OpportunityGalaxyProps } from "./types";

export const GALAXY_BACKDROP =
  "radial-gradient(ellipse at 30% 40%, rgb(139 92 246 / .25), transparent 60%), radial-gradient(ellipse at 70% 60%, rgb(34 211 238 / .18), transparent 55%), #07080c";

const EXTENT = R_ROLLING_MIN + R_ROLLING_SPAN + 1;

interface Props extends OpportunityGalaxyProps {
  /** Shown as a caption, e.g. "WebGL unavailable". */
  note?: string;
}

export function GalaxyFallback({ items, selectedId, onSelect, filterType, note }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const layout = useMemo(() => computeLayout(items, Date.now()), [items]);
  const selectedIdx = selectedId ? (layout.indexById.get(selectedId) ?? -1) : -1;

  const project = (w: number, h: number, i: number): [number, number] => {
    const s = Math.min(w, h) / 2 / EXTENT;
    return [w / 2 + layout.positions[i * 3]! * s, h / 2 + layout.positions[i * 3 + 2]! * s];
  };

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < layout.count; i++) {
        const t = layout.types[i]!;
        const dim = filterType && layout.items[i]!.type !== filterType;
        const [x, y] = project(w, h, i);
        const r = 1.2 + layout.sizes[i]! * 5;
        ctx.globalAlpha = dim ? DIM_ALPHA : 0.35 + 0.5 * Math.min(1, layout.brightness[i]! / 1.2);
        ctx.fillStyle = TYPE_HEX[t] ?? "#fff";
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      if (selectedIdx >= 0) {
        const [x, y] = project(w, h, selectedIdx);
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.stroke();
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, filterType, selectedIdx]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best = -1;
    let bestD = 14 * 14;
    for (let i = 0; i < layout.count; i++) {
      if (filterType && layout.items[i]!.type !== filterType) continue;
      const [x, y] = project(rect.width, rect.height, i);
      const d = (x - mx) ** 2 + (y - my) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) onSelect(layout.items[best]!.id);
  };

  return (
    <div className="absolute inset-0" style={{ background: GALAXY_BACKDROP }}>
      <canvas ref={ref} onClick={onClick} className="h-full w-full cursor-pointer" aria-label="Opportunity map (2D fallback)" />
      {note ? <span className="pointer-events-none absolute bottom-3 left-4 text-xs text-fg-subtle">{note}</span> : null}
    </div>
  );
}
