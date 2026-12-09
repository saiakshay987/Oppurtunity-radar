// Tooltip text helpers (owner: 3D agent).
import { URGENT_DAYS } from "./constants";

export interface Countdown {
  /** Small-caps label, e.g. "CLOSES IN". */
  label: string;
  /** Short value for the dot-matrix face, e.g. "4D 3H". */
  value: string;
  /** Closes in fewer than URGENT_DAYS days (and has not closed yet). */
  urgent: boolean;
}

/** "CLOSES IN 4D 3H" / "CLOSES IN 5H" / "CLOSED" / "ROLLING". */
export function countdownParts(deadline: string | null, now: number): Countdown {
  if (!deadline) return { label: "DEADLINE", value: "ROLLING", urgent: false };
  const ms = Date.parse(deadline) - now;
  if (Number.isNaN(ms)) return { label: "DEADLINE", value: "ROLLING", urgent: false };
  if (ms <= 0) return { label: "STATUS", value: "CLOSED", urgent: false };
  const hours = Math.floor(ms / 3_600_000);
  const urgent = ms < URGENT_DAYS * 86_400_000;
  if (hours < 1) return { label: "CLOSES IN", value: `${Math.max(1, Math.floor(ms / 60_000))}M`, urgent };
  if (hours < 24) return { label: "CLOSES IN", value: `${hours}H`, urgent };
  return { label: "CLOSES IN", value: `${Math.floor(hours / 24)}D ${hours % 24}H`, urgent };
}
