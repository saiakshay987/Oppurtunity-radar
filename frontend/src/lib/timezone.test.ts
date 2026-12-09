import { format } from "date-fns";
import { describe, expect, it } from "vitest";
import { countdown, fullDate, shortDate } from "./format";
import { deadlineLevel } from "./theme";

// The API sends UTC ("...Z"); everything the user sees must be in the browser's local zone.
// An item closing at 23:59:59 IST on 10 Dec is 18:29:59Z on the wire.
const LATE_NIGHT_IST = "2026-12-10T18:29:59Z";
// 01:30 IST on 11 Dec = still 10 Dec in UTC: the calendar day differs between the two zones.
const AFTER_MIDNIGHT_IST = "2026-12-10T20:00:00Z";

function withTz<T>(tz: string, fn: () => T): T {
  const prev = process.env.TZ;
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
}

describe("deadline display follows the browser time zone", () => {
  it("IST: shows 23:59 on the 10th, not the UTC time", () => {
    withTz("Asia/Kolkata", () => {
      expect(fullDate(LATE_NIGHT_IST)).toBe("Thu, 10 Dec 2026 · 23:59 GMT+5:30");
      expect(shortDate(LATE_NIGHT_IST)).toBe("10 Dec 2026");
    });
  });
  it("IST vs UTC: the calendar day (timeline bucket) moves with the zone", () => {
    withTz("Asia/Kolkata", () => expect(format(new Date(AFTER_MIDNIGHT_IST), "yyyy-MM-dd HH:mm")).toBe("2026-12-11 01:30"));
    withTz("UTC", () => expect(format(new Date(AFTER_MIDNIGHT_IST), "yyyy-MM-dd HH:mm")).toBe("2026-12-10 20:00"));
  });
  it("US Pacific: same instant, previous evening", () => {
    withTz("America/Los_Angeles", () => expect(fullDate(LATE_NIGHT_IST)).toBe("Thu, 10 Dec 2026 · 10:29 GMT-8"));
  });
});

describe("countdown / badge level are zone independent (pure instants)", () => {
  // "now" = 21:30 IST on 8 Dec = 16:00Z; the deadline is 2 days 2.5 h later (red: under 3 days)
  const now = Date.parse("2026-12-08T16:00:00Z");
  it.each(["Asia/Kolkata", "UTC", "America/Los_Angeles"])("%s", (tz) => {
    withTz(tz, () => {
      expect(countdown(LATE_NIGHT_IST, now)).toBe("2d 2h");
      expect(deadlineLevel(LATE_NIGHT_IST, now)).toBe("urgent"); // 2.1 days < 3 
    });
  });
});
