import { defineConfig } from "vitest/config";

/**
 * Unit-test harness for the pure logic modules under `src/lib/`.
 *
 * `globals` stays OFF on purpose: tests import `describe` / `it` / `expect`
 * from "vitest" explicitly, so `tsconfig.app.json` keeps its
 * `types: ["vite/client"]` list and `tsc -b` (npm run build) stays clean.
 */
export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "api/**/*.test.js"],
    restoreMocks: true,
  },
});
