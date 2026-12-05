// The browser tests: tests/*.spec.ts on the echo fixture, the test packages and
// the λ-calculus templates (the core, the sandbox frame, the elements), in
// Chromium, Firefox and WebKit from nixpkgs (modules/dev/playwright.nix). Two servers serve what tests/prepare.ts built: one with
// the full headers, one with none, since the frame must be contained on a
// host that sends no headers (docs/plan.md D6). A third serves the consuming
// site (modules/dev/consumer.nix) when E2E_CONSUMER names it (D35).
import { defineConfig, devices } from "@playwright/test";
import { FRAMEWORKS, FULL, NONE, PORTS, SITE } from "./tests/sites.ts";

const dir = process.env["E2E_DIR"] ?? ".cache/e2e";
const consumer = process.env["E2E_CONSUMER"];
const frameworks = process.env["E2E_FRAMEWORKS"];

// A server already on the port is reused only on request (E2E_REUSE=1): it may be
// another workspace's, serving another build.
const reuse = process.env["E2E_REUSE"] === "1";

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
      command: `node packages/testing/serve.ts ${dir} ${PORTS.full} full`,
      url: `${FULL}/index.json`,
      reuseExistingServer: reuse,
    },
    {
      command: `node packages/testing/serve.ts ${dir} ${PORTS.none} none`,
      url: `${NONE}/index.json`,
      reuseExistingServer: reuse,
    },
    ...(consumer
      ? [
          {
            command: `node packages/testing/serve.ts ${consumer} ${PORTS.site} site /playgrounds/`,
            url: `${SITE}/playgrounds/index.json`,
            reuseExistingServer: reuse,
          },
        ]
      : []),
    // The React and Preact wrappers' site (modules/dev/consumer.nix, D87).
    ...(frameworks
      ? [
          {
            command: `node packages/testing/serve.ts ${frameworks} ${PORTS.frameworks} site /playgrounds/`,
            url: `${FRAMEWORKS}/playgrounds/index.json`,
            reuseExistingServer: !process.env["CI"],
          },
        ]
      : []),
  ],
});
