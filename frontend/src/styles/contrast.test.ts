// WCAG AA guard for the theme tokens in index.css: every text token on every surface token, in both themes and in the
// soft-invert hover sets. Parses the real CSS, so changing a token without checking contrast fails here.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./index.css", import.meta.url), "utf8").split("\r\n").join("\n");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(selector + " {");
  expect(start, `selector ${selector}`).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) vars[m[1]!] = m[2]!.toLowerCase();
  return vars;
}

const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const sets: Record<string, Record<string, string>> = {
  dark: block(':root,\n[data-theme="dark"]'),
  light: block('[data-theme="light"]'),
  "dark hover (flip)": block('[data-theme="dark"] .flip:hover'),
  "light hover (flip)": block('[data-theme="light"] .flip:hover'),
};

describe("theme tokens", () => {
  it("never use pure white / black surfaces or text", () => {
    for (const [name, t] of Object.entries(sets)) {
      for (const [k, v] of Object.entries(t)) expect(["#fff", "#ffffff", "#000", "#000000"], `${name} --color-${k}`).not.toContain(v);
    }
  });

  for (const [name, t] of Object.entries(sets)) {
    it(`${name}: text tokens are >= 4.5:1 on page, panel and raised surfaces`, () => {
      for (const text of ["fg", "fg-muted", "fg-subtle", "display"]) {
        for (const bg of ["bg", "surface", "surface-2"]) {
          expect(ratio(t[text]!, t[bg]!), `${text} ${t[text]} on ${bg} ${t[bg]}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }

  it("matches the specified palette", () => {
    expect(sets.dark).toMatchObject({ bg: "#0a0a0a", surface: "#101010", "surface-2": "#161616", line: "#262626", "line-strong": "#3a3a3a", fg: "#e8e8e8", "fg-muted": "#a0a0a0", "fg-subtle": "#8a8a8a" });
    expect(sets.light).toMatchObject({ bg: "#f3f3f1", surface: "#fafaf8", line: "#d4d4d0", fg: "#1a1a1a", "fg-muted": "#555555" });
  });

  it("keeps red for fills: on-red text is >= 4.5:1 on #d71921", () => {
    expect(ratio("#f5f5f5", "#d71921")).toBeGreaterThanOrEqual(4.5);
  });
});
