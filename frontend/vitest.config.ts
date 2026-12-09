// Vitest config (QA). Kept separate from vite.config.ts so the app build config stays untouched;
// it reuses that config (aliases, React plugin) and only adds test settings.
import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // Pure-logic tests (src/lib, src/three) run in node; component tests (*.test.tsx) opt into
      // jsdom with a `// @vitest-environment jsdom` docblock.
      environment: "node",
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}"],
      css: false,
    },
  }),
);
