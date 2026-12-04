// SPDX-License-Identifier: MIT OR Apache-2.0
/** A valid manifest and output declarations, for this package's tests and the core's. */
import type { Manifest } from "./manifest.ts";

const hash = (c: string): string => c.repeat(64);

export const toyManifest = (): Manifest => ({
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "0.1.0",
  aliases: ["toy-lambda"],
  extensions: [".lam"],
  grammar: { scopeName: "source.toy", path: "toy.tmLanguage.json" },
  editor: { comments: { line: "--" }, brackets: [["(", ")"]], indentUnit: "  " },
  workers: [
    {
      id: "server",
      serves: ["lsp", "outputs"],
      variants: [
        {
          runtime: "wasm",
          entry: "wasm/server.js",
          files: [
            { path: "wasm/server.js", hash: hash("a"), bytes: 1000, compressed: 400 },
            { path: "wasm/server.wasm", hash: hash("b"), bytes: 100000, compressed: 30000 },
          ],
          probes: ["gc"],
          policy: "wasm",
        },
        {
          runtime: "js",
          entry: "js/server.js",
          files: [{ path: "js/server.js", hash: hash("c"), bytes: 200000, compressed: 50000 }],
          policy: "eval",
        },
      ],
    },
  ],
  outputs: [
    {
      id: "run",
      title: "Normal form",
      triggers: ["run"],
      kinds: ["text/plain", "application/vnd.playground.code+json"],
    },
    {
      id: "tree",
      title: "Syntax tree",
      triggers: ["demand"],
      needs: "selection",
      kinds: ["application/vnd.playground.tree+json"],
    },
  ],
  examples: [{ name: "identity", path: "examples/id.lam", expected: "examples/id.out" }],
  license: "MIT",
});
