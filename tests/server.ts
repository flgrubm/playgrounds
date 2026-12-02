/**
 * The e2e tests' static server: serves a directory, logs every request,
 * and sends the headers of one of two modes:
 *
 *   full   the page's strict CSP, and each frame document's own policy with
 *          `frame-ancestors 'self'` and `sandbox`, plus `X-Frame-Options:
 *          DENY` everywhere, as a host that adds it to every path would
 *          (docs/plan.md D18)
 *   none   no headers at all: the frame must still be contained (D6)
 *
 *   site   a built site with its own policy in a meta element: no page CSP
 *          header, and the frame documents' headers under `base`
 *
 * `GET /__requests` returns the log and clears it, so a test can assert what
 * the sandbox fetched (nothing).
 *
 *   node tests/server.ts <dir> <port> <full|none|site> [base]
 */
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const [dir = ".", portText = "4310", mode = "full", base = "/"] = process.argv.slice(2);
const frames = JSON.parse(await readFile(join(dir, base, "frames.json"), "utf8")) as Record<
  string,
  { path: string; header: string }
>;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".txt": "text/plain",
  ".css": "text/css",
  ".svg": "image/svg+xml",
};

const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function headersFor(path: string): Record<string, string> {
  if (mode === "none") return {};
  // A frame document under `base`, or under a nested playgrounds directory.
  const frame = Object.values(frames).find(
    (f) => `${base}${f.path}` === path || path.endsWith(`/playgrounds/${f.path}`),
  );
  const common = {
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
  if (frame)
    return { ...common, "Content-Security-Policy": `${frame.header}; frame-ancestors 'self'` };
  if (mode === "site") return common;
  return { ...common, "Content-Security-Policy": PAGE_CSP };
}

let log: string[] = [];
createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname === "/__requests") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(log));
    log = [];
    return;
  }
  log.push(`${request.method} ${url.pathname}`);
  const path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = join(dir, path.endsWith("/") ? `${path}index.html` : path);
  try {
    if (!(await stat(file)).isFile()) throw new Error("not a file");
    const body = await readFile(file);
    response.writeHead(200, {
      "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
      ...headersFor(url.pathname),
    });
    response.end(body);
  } catch {
    response.writeHead(404, headersFor(url.pathname));
    response.end("not found");
  }
}).listen(Number(portText), "127.0.0.1", () =>
  console.log(`serving ${dir} on http://127.0.0.1:${portText} (${mode} headers)`),
);
