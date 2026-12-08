import { describe, expect, it } from "vitest";
import { deadlineLevel } from "./theme";

describe("deadlineLevel", () => {
  const now = Date.parse("2026-12-09T00:00:00Z");
  it("classifies deadlines", () => {
    expect(deadlineLevel(null, now)).toBe("rolling");
    expect(deadlineLevel("2026-12-10T00:00:00Z", now)).toBe("urgent");
    expect(deadlineLevel("2026-12-14T00:00:00Z", now)).toBe("soon");
    expect(deadlineLevel("2026-12-30T00:00:00Z", now)).toBe("ok");
    expect(deadlineLevel("2026-12-01T00:00:00Z", now)).toBe("expired");
  });
});
