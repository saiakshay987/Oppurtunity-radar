// Tiny animation helpers (owner: 3D agent). Allocation-free; safe to call every frame.

/** Frame-rate independent exponential approach. Returns the new value. */
export function approach(value: number, target: number, dt: number, rate: number): number {
  const next = value + (target - value) * (1 - Math.exp(-dt * rate));
  return Math.abs(target - next) < 0.002 ? target : next;
}
