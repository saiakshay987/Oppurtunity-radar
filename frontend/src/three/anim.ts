// Tiny animation helpers (owner: Agent D). Allocation-free; safe to call every frame.

/** Two cross-fading slots, so changing target fades the old one out while the new one fades in. */
export class FadeSlots {
  a = -1;
  aAmt = 0;
  b = -1;
  bAmt = 0;

  /** Returns true while anything is still moving. */
  step(target: number, dt: number, rate = 10): boolean {
    if (target !== this.a) {
      this.b = this.a;
      this.bAmt = this.aAmt;
      this.a = target;
      this.aAmt = 0;
    }
    const k = 1 - Math.exp(-dt * rate);
    const aGoal = this.a >= 0 ? 1 : 0;
    this.aAmt += (aGoal - this.aAmt) * k;
    this.bAmt += (0 - this.bAmt) * k;
    if (Math.abs(aGoal - this.aAmt) < 0.003) this.aAmt = aGoal;
    if (this.bAmt < 0.003) {
      this.bAmt = 0;
      this.b = -1;
    }
    return this.aAmt !== aGoal || this.bAmt !== 0;
  }
}

/** Frame-rate independent exponential approach. Returns the new value. */
export function approach(value: number, target: number, dt: number, rate: number): number {
  const next = value + (target - value) * (1 - Math.exp(-dt * rate));
  return Math.abs(target - next) < 0.002 ? target : next;
}
