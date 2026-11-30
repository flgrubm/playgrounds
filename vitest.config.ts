// Unit tests: plain TypeScript next to the code it tests (packages/ and
// languages/), with fast-check for properties. The browser-level tests are
// Playwright's (tests/).
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/**/*.test.ts", "languages/**/*.test.ts"],
  },
});
