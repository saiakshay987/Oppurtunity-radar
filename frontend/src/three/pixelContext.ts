// Shared per-canvas pixel-pass state (owner: 3D agent). Created by GalaxyCanvas' stage, read by every scene part.
import { createContext, useContext, type MutableRefObject } from "react";
import type { Vector2 } from "three";
import type { PixelGrid } from "./pixel";

export interface PixelShared {
  /** Current art-pixel grid (mutated on resize / quality change; read it inside frame loops and handlers). */
  grid: MutableRefObject<PixelGrid>;
  /** Render-target size in art pixels: one object shared by every material's `uRes`. */
  uRes: { value: Vector2 };
  /** Scene time in seconds; frozen at 0 when the scene is "still" (reduced motion / lowest quality tier). */
  uTime: { value: number };
}

export const PixelContext = createContext<PixelShared | null>(null);

export function usePixel(): PixelShared {
  const ctx = useContext(PixelContext);
  if (!ctx) throw new Error("usePixel must be used inside the galaxy stage");
  return ctx;
}

/** "#rrggbb" -> 0..1 triple, WITHOUT colour-space conversion (the pipeline writes raw values). */
export function hexToRgb01(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
