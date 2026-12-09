// Shared per-canvas simulation clock (owner: FINAL-UI agent).
//
// `time` is the SCENE time: it advances at `timeScale` x real time and is the ONE value that is uploaded as `uTime` to the
// orb shader and used by CPU picking / camera glides, so the two always agree. `timeScale` eases to HOVER_TIME_SCALE while
// an orb is hovered and to 0 while one is selected. `clock` is real time (selection blink, pulse, star twinkle).
import { createContext, useContext } from "react";

export interface Sim {
  time: number;
  timeScale: number;
  timeTarget: number;
  /** Reduced motion / static quality tier: time and clock stay at 0 (orbs at their start angles, no pulse). */
  still: boolean;
  clock: number;
  uTime: { value: number };
  uClock: { value: number };
  /** Distance of the camera from the origin, for the depth fade of the orbs. */
  uCamDist: { value: number };
}

export function createSim(): Sim {
  return { time: 0, timeScale: 1, timeTarget: 1, still: false, clock: 0, uTime: { value: 0 }, uClock: { value: 0 }, uCamDist: { value: 40 } };
}

export const SimContext = createContext<Sim | null>(null);

export function useSim(): Sim {
  const s = useContext(SimContext);
  if (!s) throw new Error("useSim must be used inside the galaxy canvas");
  return s;
}

/** Scene time at which the clock will have (almost) stopped if the target is 0 from now on: time + integral of an exponential decay. */
export function settledTime(sim: Sim, rate: number): number {
  return sim.still ? sim.time : sim.time + sim.timeScale / rate;
}
