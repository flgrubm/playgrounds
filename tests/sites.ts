/**
 * The test servers (playwright.config.ts): full headers, none, and the
 * consuming site (E2E_CONSUMER) when set. Their ports come from E2E_PORT
 * (default 4310, and the next two); the dev shell's `e2e` picks three free
 * ones, so that runs in several workspaces at once do not share servers.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const port = Number(process.env["E2E_PORT"] ?? 4310);

export const FULL = `http://127.0.0.1:${port}`;
export const NONE = `http://127.0.0.1:${port + 1}`;
export const SITE = `http://127.0.0.1:${port + 2}`;
export const PORTS = { full: port, none: port + 1, site: port + 2 };

/** Whether the e2e directory has the package (its `index.json`): a spec of a built package skips without it. */
export function hasPackage(id: string): boolean {
  try {
    const index = JSON.parse(
      readFileSync(join(process.env["E2E_DIR"] ?? ".cache/e2e", "index.json"), "utf8"),
    ) as { packages: { id: string }[] };
    return index.packages.some((p) => p.id === id);
  } catch {
    return false;
  }
}
