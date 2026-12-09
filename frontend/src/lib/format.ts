import { format, formatDistanceToNowStrict } from "date-fns";

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** "2d 4h" / "5h 12m" / "12m" / "Closed". Pure: pass `now` for tests. */
export function countdown(deadline: string, now: number = Date.now()): string {
  const ms = Date.parse(deadline) - now;
  if (Number.isNaN(ms)) return "";
  if (ms <= 0) return "Closed";
  if (ms >= DAY) {
    const d = Math.floor(ms / DAY);
    const h = Math.floor((ms % DAY) / HOUR);
    // beyond ~2 weeks the hours are noise
    return d >= 14 ? `${d}d` : `${d}d ${h}h`;
  }
  if (ms >= HOUR) return `${Math.floor(ms / HOUR)}h ${Math.floor((ms % HOUR) / MIN)}m`;
  return `${Math.max(1, Math.floor(ms / MIN))}m`;
}

/** Absolute date in the *browser's* local time zone (API timestamps are UTC), with the offset so it is never ambiguous. */
export function fullDate(iso: string): string {
  return format(new Date(iso), "EEE, d MMM yyyy · HH:mm zzz");
}

export function shortDate(iso: string): string {
  return format(new Date(iso), "d MMM yyyy");
}

export function relative(iso: string): string {
  return `${formatDistanceToNowStrict(new Date(iso))} ago`;
}

export function initials(name: string): string {
  const cleaned = name.replace(/\(.*?\)/g, "").trim();
  const parts = cleaned.split(/[\s\-_.]+/).filter(Boolean);
  const a = parts[0]?.[0] ?? "?";
  const b = parts.length > 1 ? (parts[1]?.[0] ?? "") : (parts[0]?.[1] ?? "");
  return (a + b).toUpperCase();
}

/** Stable hue from a string so every org gets its own initials colour. */
export function hueOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

export function titleCase(s: string): string {
  return s.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
