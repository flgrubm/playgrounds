/**
 * The e2e tests' static server: serves a directory with `playgrounds/serve`
 * (docs/plan.md D68) and logs every request. A playgrounds directory gets
 * the header rules of its `headers.json`; the host's own headers come from
 * the mode:
 *
 *   full   the page's strict CSP on every path, and `X-Frame-Options: DENY`,
 *          as a host that adds it to every path would (D18): each frame
 *          document's own policy replaces the CSP, and `frame-ancestors 'self'`
 *          overrides the rest
 *   none   no headers at all: the frame must still be contained (D6)
 *   site   a built site with its own policy in a meta element: no page CSP
 *          header
 *
 * The directory at `base` (default `/`) is the playgrounds directory; one at
 * `chat/playgrounds/` (a nested base, precompressed) is served too when there.
 *
 * `GET /__requests` returns the log and clears it, so a test can assert what
 * the sandbox fetched (nothing).
 *
 *   node tests/server.ts <dir> <port> <full|none|site> [base]
 */
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { serveDirectory, toNodeHandler } from "../packages/serve/index.ts";

const [dir = ".", portText = "4310", mode = "full", base = "/"] = process.argv.slice(2);
const NESTED = "/chat/playgrounds/";

const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const common = {
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};
const siteHeaders = (): Record<string, string> =>
  mode === "none"
    ? {}
    : mode === "site"
      ? common
      : { ...common, "Content-Security-Policy": PAGE_CSP };

const options = {
  ...(mode === "none" ? { headers: false as const } : { siteHeaders }),
};
const handlers = [
  ...(existsSync(join(dir, NESTED, "index.json"))
    ? [serveDirectory(join(dir, NESTED), { ...options, base: NESTED, precompressed: true })]
    : []),
  ...(base === "/" ? [] : [serveDirectory(join(dir, base), { ...options, base })]),
  serveDirectory(dir, { ...options, base: "/" }),
].map(toNodeHandler);

let log: string[] = [];
createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname === "/__requests") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(log));
    log = [];
    return;
  }
  log.push(`${request.method} ${url.pathname}`);
  const next = (i: number) => {
    const handler = handlers[i];
    if (!handler) {
      response.writeHead(404, mode === "none" ? {} : siteHeaders());
      response.end("not found");
      return;
    }
    handler(request, response, () => next(i + 1));
  };
  next(0);
}).listen(Number(portText), "127.0.0.1", () =>
  console.log(`serving ${dir} on http://127.0.0.1:${portText} (${mode} headers)`),
);
