// Tooltip text helpers (owner: Agent D).

/** "Closes in 4d 3h" / "Closes in 5h" / "Closed" / "Rolling". */
export function formatCountdown(deadline: string | null, now: number): string {
  if (!deadline) return "Rolling";
  const ms = Date.parse(deadline) - now;
  if (Number.isNaN(ms)) return "Rolling";
  if (ms <= 0) return "Closed";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return `Closes in ${Math.max(1, Math.floor(ms / 60_000))}m`;
  if (hours < 24) return `Closes in ${hours}h`;
  const days = Math.floor(hours / 24);
  return `Closes in ${days}d ${hours % 24}h`;
}
