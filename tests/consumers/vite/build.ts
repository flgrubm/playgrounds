// Builds the site of a consuming project that uses the React and Preact wrappers
// (docs/plan.md D87): Vite bundles the client of each page, Node renders each page on
// the server (the way a framework's server rendering would) into its HTML, and the built
// playgrounds directory is copied in at /playgrounds/.
//
//   PLAYGROUNDS_DIR=<built directory> node build.ts <out>
import { cp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { h } from "preact";
import { render } from "preact-render-to-string";
import { build } from "vite";
import { App as PreactApp } from "./src/preact/App.ts";
import { App as ReactApp } from "./src/react/App.ts";

const [out] = process.argv.slice(2);
const playgrounds = process.env["PLAYGROUNDS_DIR"];
if (!out || !playgrounds) {
  console.error("usage: PLAYGROUNDS_DIR=<dir> build.ts <out>");
  process.exit(2);
}

await build({
  configFile: false,
  logLevel: "warn",
  build: {
    outDir: out,
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        "react-client": join(import.meta.dirname, "src/react/client.ts"),
        "preact-client": join(import.meta.dirname, "src/preact/client.ts"),
      },
      output: { entryFileNames: "assets/[name].js", chunkFileNames: "assets/[name]-[hash].js" },
    },
  },
});

// The page's own policy, as a meta element: what a page with playgrounds needs and no more.
const policy =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:; base-uri 'none'; form-action 'none'";

const page = (title: string, body: string, client: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${policy}" />
    <title>${title}</title>
  </head>
  <body>
    <div id="root">${body}</div>
    <script type="module" src="/assets/${client}.js"></script>
  </body>
</html>
`;

const pages: [string, string, string][] = [
  ["react", renderToString(createElement(ReactApp)), "react-client"],
  ["preact", render(h(PreactApp, null)), "preact-client"],
];
for (const [name, body, client] of pages) {
  await mkdir(join(out, name), { recursive: true });
  await writeFile(join(out, name, "index.html"), page(`${name} wrappers`, body, client));
}
await cp(playgrounds, join(out, "playgrounds"), { recursive: true });
