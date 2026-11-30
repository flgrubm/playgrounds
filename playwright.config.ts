// The browser tests (tests/*.spec.ts): the core, the sandbox frame and test
// packages in Chromium, Firefox and WebKit, from nixpkgs (modules/
// playwright.nix). Two servers serve what tests/prepare.ts built: one with
// the full headers, one with none, since the frame must be contained on a
// host that sends no headers (docs/plan.md D6).
import { defineConfig, devices } from "@playwright/test";
import { FULL, NONE, PORTS } from "./tests/sites.ts";

const dir = process.env["E2E_DIR"] ?? ".cache/e2e";

export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: process.env["CI"] ? "line" : "list",
  timeout: 60_000,
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      command: `node tests/server.ts ${dir} ${PORTS.full} full`,
      url: `${FULL}/frames.json`,
      reuseExistingServer: !process.env["CI"],
    },
    {
      command: `node tests/server.ts ${dir} ${PORTS.none} none`,
      url: `${NONE}/frames.json`,
      reuseExistingServer: !process.env["CI"],
    },
  ],
});
