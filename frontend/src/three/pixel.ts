// Pure pixel-art maths shared by the shaders (mirrored in GLSL), the picking code and the 2D fallback
// (owner: 3D agent). No React, no WebGL: unit-testable.
import {
  DOT_MASK_MIN_CELL,
  MIN_RT_WIDTH,
  NODE_DEPTH_MAX,
  NODE_DEPTH_MIN,
  NODE_FLOOR_PX,
  NODE_MAX_PX,
  NODE_MIN_PX,
  NODE_REF_DEPTH,
  NODE_SIZE_MIN,
  NODE_SIZE_SPAN,
  type Shape,
} from "./constants";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** The art-pixel grid of the low-res render target and how it maps onto the canvas. */
export interface PixelGrid {
  /** Device pixels per art pixel (always an integer, so cells never straddle device pixels). */
  cell: number;
  /** Render target size in art pixels. */
  w: number;
  h: number;
  /** CSS pixels per art pixel (cell / dpr). */
  cellCss: number;
  /** True when the art pixels are big enough to be drawn as round dots. */
  dots: boolean;
}

/**
 * ~1/`pixelCss` of the canvas size, but never narrower than `minWidth` art pixels.
 * @param pixelCss desired CSS pixels per art pixel (PIXEL_SIZE, or more at lower quality tiers)
 */
export function computeGrid(cssW: number, cssH: number, dpr: number, pixelCss: number, minWidth = MIN_RT_WIDTH): PixelGrid {
  const devW = Math.max(1, Math.round(cssW * dpr));
  const devH = Math.max(1, Math.round(cssH * dpr));
  const wanted = Math.max(1, Math.round(pixelCss * dpr));
  const cell = Math.max(1, Math.min(wanted, Math.floor(devW / minWidth)));
  return {
    cell,
    w: Math.max(1, Math.ceil(devW / cell)),
    h: Math.max(1, Math.ceil(devH / cell)),
    cellCss: cell / dpr,
    dots: cell >= DOT_MASK_MIN_CELL,
  };
}

// ---- shapes -----------------------------------------------------------------------------------------
/**
 * Is the art pixel at integer offset (x, y) from the node centre (y up) inside a glyph of half-size `rr`
 * (`rr` = k + 0.5, so every test is tie-free)? Mirrors `inShape()` in shaders.ts.
 */
export function shapeContains(shape: Shape, x: number, y: number, rr: number): boolean {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  switch (shape) {
    case "diamond":
      return ax + ay <= rr;
    case "circle":
      return x * x + y * y <= rr * rr;
    case "square":
      return Math.max(ax, ay) <= rr;
    case "triangle":
      // apex up: the half width grows linearly from the top row to the bottom row
      return y <= rr && y >= -rr && ax <= (rr - y) / 2;
  }
}

/** Number of art pixels a glyph covers (used by tests and to size the 2D fallback). */
export function shapeArea(shape: Shape, rr: number): number {
  let n = 0;
  const k = Math.floor(rr);
  for (let y = -k; y <= k; y++) for (let x = -k; x <= k; x++) if (shapeContains(shape, x, y, rr)) n++;
  return n;
}

// ---- node radius ------------------------------------------------------------------------------------
/** 0..1 from the world-space node size produced by layout.nodeSize(). */
export function sizeNorm(size: number): number {
  return clamp((size - NODE_SIZE_MIN) / NODE_SIZE_SPAN, 0, 1);
}

/**
 * Half-size of a node glyph in art pixels (always k + 0.5). Mirrors the vertex shader.
 * @param sizeN 0..1 match-score size
 * @param depth distance along the camera axis
 * @param crowd 0.6..1, shrinks nodes when there are many
 * @param vis 0..1 filter visibility (filtered-out nodes shrink)
 */
export function nodeHalfPx(sizeN: number, depth: number, crowd: number, vis = 1): number {
  const base = (NODE_MIN_PX + (NODE_MAX_PX - NODE_MIN_PX) * sizeN) * crowd * (0.65 + 0.35 * vis);
  const persp = clamp(Math.sqrt(NODE_REF_DEPTH / Math.max(depth, 0.1)), NODE_DEPTH_MIN, NODE_DEPTH_MAX);
  return Math.floor(Math.max(base * persp, NODE_FLOOR_PX)) + 0.5;
}

export function crowdFactor(count: number): number {
  return clamp(Math.sqrt(200 / Math.max(1, count)), 0.6, 1);
}

// ---- dithering ----------------------------------------------------------------------------------------
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;

/** Bayer 4x4 threshold in (0, 1) for art pixel (x, y). */
export function bayer4(x: number, y: number): number {
  return (BAYER4[(y & 3) * 4 + (x & 3)]! + 0.5) / 16;
}

/**
 * Ordered dither of a luminance (0..1) to black (0), mid grey (1, only if `twoTone`) or white (2).
 * Mirrors the post pass in shaders.ts.
 */
export function dither(lum: number, threshold: number, twoTone: boolean): 0 | 1 | 2 {
  if (!twoTone) return lum > threshold ? 2 : 0;
  if (lum < 0.5) return lum * 2 > threshold ? 1 : 0;
  return (lum - 0.5) * 2 > threshold ? 2 : 1;
}
