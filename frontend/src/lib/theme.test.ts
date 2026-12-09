import { describe, expect, it } from "vitest";
import { TYPE_COLORS, TYPE_GLYPH, deadlineLevel } from "./theme";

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

describe("type styling without colour", () => {
  it("gives every type its own glyph", () => {
    expect(TYPE_GLYPH).toEqual({ hackathon: "◆", internship: "●", job: "■", event: "▲" });
    expect(new Set(Object.values(TYPE_GLYPH)).size).toBe(4);
  });
  it("keeps TYPE_COLORS but only as neutral greys", () => {
    for (const hex of Object.values(TYPE_COLORS)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      expect(r === g && g === b).toBe(true);
    }
  });
});
