import { describe, expect, it } from "vitest";
import { countdown, initials, plural } from "./format";

describe("countdown", () => {
  const now = Date.parse("2026-12-09T00:00:00Z");
  it("formats days+hours, hours+minutes, minutes", () => {
    expect(countdown("2026-12-11T04:30:00Z", now)).toBe("2d 4h");
    expect(countdown("2026-12-09T05:12:00Z", now)).toBe("5h 12m");
    expect(countdown("2026-12-09T00:12:30Z", now)).toBe("12m");
    expect(countdown("2026-12-09T00:00:10Z", now)).toBe("1m");
  });
  it("drops hours beyond two weeks and reports closed", () => {
    expect(countdown("2026-12-30T10:00:00Z", now)).toBe("21d");
    expect(countdown("2026-12-08T00:00:00Z", now)).toBe("Closed");
  });
});

describe("initials / plural", () => {
  it("builds initials, ignoring '(Fake Co)' suffixes", () => {
    expect(initials("Nimbus Labs (Fake Co)")).toBe("NL");
    expect(initials("Stripe")).toBe("ST");
  });
  it("pluralises", () => {
    expect(plural(1, "item")).toBe("1 item");
    expect(plural(3, "item")).toBe("3 items");
  });
});
