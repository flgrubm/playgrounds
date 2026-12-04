/**
 * The test servers (playwright.config.ts): full headers, none, the consuming
 * site (E2E_CONSUMER) and the repository's own site (E2E_DOCS), each of the
 * last two when set. Their ports come from E2E_PORT (default 4310, and the
 * next three), so that runs in several checkouts at once do not share servers.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const port = Number(process.env["E2E_PORT"] ?? 4310);

export const FULL = `http://127.0.0.1:${port}`;
export const NONE = `http://127.0.0.1:${port + 1}`;
export const SITE = `http://127.0.0.1:${port + 2}`;
export const DOCS = `http://127.0.0.1:${port + 3}`;
export const PORTS = { full: port, none: port + 1, site: port + 2, docs: port + 3 };

/** Whether the e2e directory has the package (its `index.json`): a built-in language's specs skip without it. */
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
