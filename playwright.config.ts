// The browser tests: tests/*.spec.ts on the echo fixture and test packages (the
// core, the sandbox frame, the elements), tests/languages/ on built-in languages,
// in Chromium, Firefox and WebKit from nixpkgs (modules/playwright.nix). Two servers serve what tests/prepare.ts built: one with
// the full headers, one with none, since the frame must be contained on a
// host that sends no headers (docs/plan.md D6). A third serves the consuming
// site (modules/dev/consumer.nix) when E2E_CONSUMER names it (D35), a fourth the
// repository's own site (modules/dev/site.nix) when E2E_DOCS does (D36).
import { defineConfig, devices } from "@playwright/test";
import { DOCS, FULL, NONE, PORTS, SITE } from "./tests/sites.ts";

const dir = process.env["E2E_DIR"] ?? ".cache/e2e";
const consumer = process.env["E2E_CONSUMER"];
const docs = process.env["E2E_DOCS"];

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
      reuseExistingServer: !process.env["CI"],
    },
    {
      command: `node packages/testing/serve.ts ${dir} ${PORTS.none} none`,
      url: `${NONE}/index.json`,
      reuseExistingServer: !process.env["CI"],
    },
    ...(consumer
      ? [
          {
            command: `node packages/testing/serve.ts ${consumer} ${PORTS.site} site /playgrounds/`,
            url: `${SITE}/playgrounds/index.json`,
            reuseExistingServer: !process.env["CI"],
          },
        ]
      : []),
    ...(docs
      ? [
          {
            command: `node packages/testing/serve.ts ${docs} ${PORTS.docs} full /playgrounds/`,
            url: `${DOCS}/playgrounds/index.json`,
            reuseExistingServer: !process.env["CI"],
          },
        ]
      : []),
  ],
});
