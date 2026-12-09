// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTheme } from "./theme";

describe("theme store", () => {
  afterEach(() => {
    useTheme.getState().setTheme("dark");
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("toggles the data-theme attribute and persists the choice", () => {
    expect(useTheme.getState().theme).toBe("dark");
    useTheme.getState().toggle();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("oppradar-theme")).toBe("light");
    useTheme.getState().toggle();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("oppradar-theme")).toBe("dark");
  });

  it("still switches when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => useTheme.getState().setTheme("light")).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
