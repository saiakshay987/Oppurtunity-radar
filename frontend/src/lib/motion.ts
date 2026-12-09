/** Stepped ("mechanical") easing for framer-motion: the value jumps in `n` discrete steps. */
export const stepEase =
  (n: number) =>
  (t: number): number =>
    t >= 1 ? 1 : Math.floor(t * n) / n;

/** Standard transition for entrances / reveals: 120 ms, 4 steps. */
export const STEP = { duration: 0.12, ease: stepEase(4) } as const;
/** Slightly longer one for the drawer slide (still under 150 ms of "soft" motion; it is steps, not a curve). */
export const STEP_SLIDE = { duration: 0.15, ease: stepEase(5) } as const;
