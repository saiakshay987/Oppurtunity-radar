// The per-type glyph as inline SVG (owner: 3D agent): diamond / circle / square / triangle, filled with
// currentColor. Same shapes the galaxy draws, exported so a legend / chip can match the scene exactly.
import { TYPE_SHAPE, type Shape } from "./constants";
import type { OppType } from "@/api/types";

const POINTS: Record<Exclude<Shape, "circle">, string> = {
  diamond: "6,0.5 11.5,6 6,11.5 0.5,6",
  square: "1.5,1.5 10.5,1.5 10.5,10.5 1.5,10.5",
  triangle: "6,0.8 11.4,10.6 0.6,10.6",
};

export function ShapeGlyph({ shape, size = 12, className }: { shape: Shape; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="currentColor" aria-hidden className={className} shapeRendering="crispEdges">
      {shape === "circle" ? <circle cx="6" cy="6" r="5.2" /> : <polygon points={POINTS[shape]} />}
    </svg>
  );
}

export function TypeGlyph({ type, size, className }: { type: OppType; size?: number; className?: string }) {
  return <ShapeGlyph shape={TYPE_SHAPE[type]} size={size} className={className} />;
}
