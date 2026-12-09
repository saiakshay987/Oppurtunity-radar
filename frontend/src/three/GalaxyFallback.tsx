// 2D fallback when WebGL is unavailable or the 3D scene throws (owner: 3D agent).
// Same Nothing-OS look as the 3D view: dot-grid backdrop, a static top-down scatter drawn on the same art-pixel
// grid (nearest-neighbour upscaled), glyph shapes instead of colours, Bayer-dithered greys, red for selection /
// urgency only. Still clickable and honours `filterType`.
import { useEffect, useMemo, useRef } from "react";
import {
  COLORS,
  DIM_LUM,
  FONT_MONO,
  GUIDE_DAYS,
  PIXEL_SIZE,
  R_ROLLING_MIN,
  R_ROLLING_SPAN,
  TWO_TONE,
  TYPE_SHAPE,
} from "./constants";
import { computeLayout, radiusForDays } from "./layout";
import { bayer4, computeGrid, crowdFactor, dither, nodeHalfPx, shapeContains, sizeNorm } from "./pixel";
import { hexToRgb01 } from "./pixelContext";
import type { OpportunityGalaxyProps } from "./types";

/** Black with a faint 12px dot grid. Used behind the 3D canvas while it loads and as the fallback backdrop. */
export const GALAXY_BACKDROP = `radial-gradient(rgba(255,255,255,0.16) 1px, transparent 1.4px) 0 0 / 12px 12px, ${COLORS.bg}`;

const EXTENT = R_ROLLING_MIN + R_ROLLING_SPAN + 1;
const rgbCss = (hex: string) => hexToRgb01(hex).map((v) => Math.round(v * 255)) as [number, number, number];
const TONES = [rgbCss(COLORS.bg), rgbCss(COLORS.mid), rgbCss(COLORS.fg)] as const;
const RED = rgbCss(COLORS.red);

interface Props extends OpportunityGalaxyProps {
  /** Shown as a caption, e.g. "WebGL unavailable". */
  note?: string;
}

export function GalaxyFallback({ items, selectedId, onSelect, filterType, note }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const layout = useMemo(() => computeLayout(items, Date.now()), [items]);
  const selectedIdx = selectedId ? (layout.indexById.get(selectedId) ?? -1) : -1;

  /** Position in CSS pixels. */
  const project = (w: number, h: number, i: number): [number, number] => {
    const s = Math.min(w, h) / 2 / EXTENT;
    return [w / 2 + layout.positions[i * 3]! * s, h / 2 + layout.positions[i * 3 + 2]! * s];
  };

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      if (!cssW || !cssH) return;
      const grid = computeGrid(cssW, cssH, 1, PIXEL_SIZE);
      canvas.width = grid.w;
      canvas.height = grid.h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const img = ctx.createImageData(grid.w, grid.h); // transparent: the dot grid shows through
      const put = (x: number, y: number, c: readonly [number, number, number]) => {
        if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) return;
        const o = (y * grid.w + x) * 4;
        img.data[o] = c[0];
        img.data[o + 1] = c[1];
        img.data[o + 2] = c[2];
        img.data[o + 3] = 255;
      };
      /** Dithered grey: black pixels stay transparent so the backdrop dots remain visible. */
      const putLum = (x: number, y: number, lum: number) => {
        const t = dither(lum, bayer4(x, y), TWO_TONE);
        if (t > 0) put(x, y, TONES[t]);
      };
      const scale = (grid.w / cssW) * (Math.min(cssW, cssH) / 2 / EXTENT); // art px per world unit
      const cx = Math.floor(grid.w / 2);
      const cy = Math.floor(grid.h / 2);

      // dotted guide circles (3 / 14 / 45 days + the rolling band)
      for (const r of [...GUIDE_DAYS.map(radiusForDays), R_ROLLING_MIN + R_ROLLING_SPAN / 2]) {
        const n = Math.max(24, Math.round(2 * Math.PI * r * scale * 0.5));
        for (let k = 0; k < n; k++) {
          if (k % 2) continue;
          const a = (k / n) * Math.PI * 2;
          putLum(Math.round(cx + Math.cos(a) * r * scale), Math.round(cy + Math.sin(a) * r * scale), 0.6);
        }
      }
      // core: dithered sphere
      const rc = 6;
      for (let y = -rc; y <= rc; y++)
        for (let x = -rc; x <= rc; x++) {
          const d = Math.hypot(x, y);
          if (d > rc) continue;
          const nz = Math.sqrt(Math.max(0, 1 - (d / rc) ** 2));
          const l = Math.max(0, (-0.45 * (x / rc) - 0.55 * (y / rc) + 0.7 * nz) / 1.0);
          putLum(cx + x, cy + y, 0.14 + 0.86 * Math.min(1, l));
        }

      // nodes: glyph per type, luminance by match, red centre when closing in < 3 days
      const crowd = crowdFactor(layout.count);
      for (let i = 0; i < layout.count; i++) {
        const type = layout.items[i]!.type;
        const dim = filterType !== undefined && type !== filterType;
        const [px, py] = project(cssW, cssH, i);
        const x0 = Math.floor(px / grid.cellCss);
        const y0 = Math.floor(py / grid.cellCss);
        const rr = nodeHalfPx(sizeNorm(layout.sizes[i]!), 52, crowd, dim ? 0 : 1);
        const lum = Math.min(1, layout.brightness[i]!) * (dim ? DIM_LUM : 1);
        const k = Math.floor(rr);
        const dotHalf = rr > 4 ? 1 : 0;
        for (let y = -k; y <= k; y++)
          for (let x = -k; x <= k; x++) {
            if (!shapeContains(TYPE_SHAPE[type], x, -y, rr)) continue; // canvas y points down
            if (layout.urgent[i] && Math.abs(x) <= dotHalf && Math.abs(y) <= dotHalf) put(x0 + x, y0 + y, RED);
            else putLum(x0 + x, y0 + y, lum);
          }
      }

      // selection: red pixel ring
      if (selectedIdx >= 0) {
        const [px, py] = project(cssW, cssH, selectedIdx);
        const x0 = Math.floor(px / grid.cellCss);
        const y0 = Math.floor(py / grid.cellCss);
        const R = Math.floor(nodeHalfPx(sizeNorm(layout.sizes[selectedIdx]!), 52, crowd)) + 5;
        for (let y = -R - 1; y <= R + 1; y++)
          for (let x = -R - 1; x <= R + 1; x++) {
            const d2 = x * x + y * y;
            if (d2 >= (R - 0.5) ** 2 && d2 < (R + 0.5) ** 2) put(x0 + x, y0 + y, RED);
          }
      }
      ctx.putImageData(img, 0, 0);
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
      <canvas
        ref={ref}
        onClick={onClick}
        className="h-full w-full cursor-pointer"
        style={{ imageRendering: "pixelated" }}
        aria-label="Opportunity map (2D fallback)"
      />
      {note ? (
        <span
          className="pointer-events-none absolute bottom-3 left-4"
          style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: COLORS.dim }}
        >
          {note}
        </span>
      ) : null}
    </div>
  );
}
