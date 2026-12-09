import { describe, expect, it } from "vitest";
import type { OpportunityWithMatch } from "@/api/types";
import { buildIcs, icsStamp } from "./ics";

const base = {
  id: "abc123",
  type: "internship",
  title: "ML Intern, Summer; 2027",
  org: "Nimbus Labs",
  url: "https://example.com/apply",
  deadline: "2026-12-13T18:29:59Z",
  match: { score: 88, reasons: ["Matches your Python"], missing_skills: [], llm_summary: null },
} as unknown as OpportunityWithMatch;

describe("ics", () => {
  it("formats UTC stamps", () => {
    expect(icsStamp("2026-12-13T18:29:59Z")).toBe("20261213T182959Z");
  });
  it("builds one VEVENT per deadline with escaping, UID and a 1-day alarm", () => {
    const ics = buildIcs([base, { ...base, id: "nodl", deadline: null }]).replaceAll("\r\n ", ""); // unfold
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics).toContain("UID:abc123@oppradar");
    expect(ics).toContain("DTSTART:20261213T182959Z");
    expect(ics).toContain("TRIGGER:-P1D");
    expect(ics).toContain(String.raw`ML Intern\, Summer\; 2027`);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
  it("folds long lines to <= 75 chars", () => {
    const long = { ...base, title: "x".repeat(200) };
    for (const line of buildIcs([long]).split("\r\n")) expect(line.length).toBeLessThanOrEqual(75);
  });
});
