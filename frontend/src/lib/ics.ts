import type { OpportunityWithMatch } from "@/api/types";

const pad = (n: number) => String(n).padStart(2, "0");

/** 20261209T060000Z */
export function icsStamp(iso: string | number | Date): string {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** RFC 5545 line folding at 75 octets (approximated by chars; fine for this content). */
function fold(line: string): string {
  if (line.length <= 73) return line;
  const out: string[] = [];
  let rest = line;
  out.push(rest.slice(0, 73));
  rest = rest.slice(73);
  while (rest.length) {
    out.push(" " + rest.slice(0, 72));
    rest = rest.slice(72);
  }
  return out.join("\r\n");
}

function vevent(o: OpportunityWithMatch, stamp: string): string[] {
  const dl = icsStamp(o.deadline as string);
  const desc = [`Match score: ${o.match.score}/100`, ...o.match.reasons.map((r) => `- ${r}`), "", `Apply: ${o.url}`].join("\n");
  return [
    "BEGIN:VEVENT",
    `UID:${o.id}@oppradar`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${dl}`,
    `DTEND:${dl}`,
    `SUMMARY:${esc(`[${o.type}] ${o.title} — ${o.org} (deadline)`)}`,
    `URL:${o.url}`,
    `DESCRIPTION:${esc(desc)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(`Deadline tomorrow: ${o.title}`)}`,
    "TRIGGER:-P1D",
    "END:VALARM",
    "END:VEVENT",
  ];
}

/** Build a VCALENDAR with one VEVENT per opportunity that has a deadline. */
export function buildIcs(items: OpportunityWithMatch[]): string {
  const stamp = icsStamp(Date.now());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//OppRadar//Deadlines//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...items.filter((o) => o.deadline).flatMap((o) => vevent(o, stamp)),
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function downloadText(filename: string, text: string, mime = "text/calendar;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
