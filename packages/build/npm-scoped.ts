/**
 * Finishes one of the scoped npm packages (docs/plan.md D82) from a directory
 * that `tsc` filled (`tsconfig.npm-workers.json` for the protocol and the
 * worker, `tsconfig.npm-remote.json` for the remote): copies that package's
 * compiled files, writes its `package.json`, README, licence texts and
 * `REUSE.toml`, and turns relative imports of the protocol layer into its
 * package name.
 *
 *   node packages/build/npm-scoped.ts protocol|worker|remote <tsc-dir> <out-dir>
 *
 * `@code-playgrounds/protocol` and `/worker` are MIT OR Apache-2.0 and import
 * nothing else of this repository; the worker depends on the protocol,
 * the protocol on nothing. `@code-playgrounds/remote` is AGPL-3.0-or-later,
 * for operators; no site-facing package depends on it.
 */
import { copyFile, cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type PackageId,
  licenses,
  moduleExports,
  names,
  protocolRange,
  readRepo,
  rewriteTree,
  root,
  writeLicences,
} from "./npm-common.ts";

const [which, tscDir, out] = process.argv.slice(2);
if ((which !== "protocol" && which !== "worker" && which !== "remote") || !tscDir || !out) {
  console.error("usage: npm-scoped.ts protocol|worker|remote <tsc-dir> <out-dir>");
  process.exit(2);
}
const id: PackageId = which;
const repo = await readRepo();
const version = id === "remote" ? repo.playgrounds.version : repo.playgrounds.protocolVersion;

await rm(out, { recursive: true, force: true });
await cp(join(tscDir, id), out, { recursive: true });
await rewriteTree(out);

const modules = (await readdir(out))
  .filter((f) => f.endsWith(".js"))
  .map((f) => f.slice(0, -".js".length));

const common = {
  name: names[id],
  version,
  repository: repo.repository,
  license: licenses[id].expression,
  type: "module",
  engines: { node: id === "remote" ? ">=24" : ">=22.12" },
};
const manifests = {
  protocol: {
    ...common,
    description:
      "The code-playgrounds package protocol: the manifest, JSON-RPC and playground/* methods as types and validators, and the pure-data layer (items, snapshots, Markdown, ANSI)",
    keywords: ["playground", "lsp", "json-rpc", "protocol", "code-playgrounds"],
    sideEffects: false,
    exports: {
      ...moduleExports(modules),
      "./schemas/*": "./schemas/*",
    },
  },
  worker: {
    ...common,
    description:
      "serve() and stdioEndpoint() for a code-playgrounds language package's worker written in TypeScript",
    keywords: ["playground", "worker", "lsp", "code-playgrounds"],
    sideEffects: false,
    exports: { ".": { types: "./index.d.ts", default: "./index.js" } },
    dependencies: { [names.protocol]: protocolRange(repo) },
  },
  remote: {
    ...common,
    description:
      "The supervisor that runs a site's code-playgrounds engines on a server: admission, limits and a jail for each worker",
    keywords: ["playground", "sandbox", "websocket", "code-playgrounds"],
    sideEffects: false,
    bin: { "playgrounds-remote": "./cli.js" },
    exports: { ".": { types: "./index.d.ts", default: "./index.js" } },
    dependencies: {
      [names.protocol]: protocolRange(repo),
      "@types/ws": `^${repo.devDependencies["@types/ws"]}`,
      ws: `^${repo.devDependencies["ws"]}`,
    },
  },
}[id];
await writeFile(join(out, "package.json"), `${JSON.stringify(manifests, null, 2)}\n`);

if (id === "protocol") await cp(join(root, "schemas"), join(out, "schemas"), { recursive: true });
if (id === "remote") {
  await mkdir(join(out, "jail"));
  await copyFile(
    join(root, "packages", "remote", "jail", "seccomp-gen.c"),
    join(out, "jail", "seccomp-gen.c"),
  );
  await copyFile(join(root, "packages", "remote", "LICENSE"), join(out, "LICENSE"));
}
await writeLicences(out, id);

const readmes = {
  protocol: `# @code-playgrounds/protocol

The package protocol of [code-playgrounds](https://github.com/playgroundkit/code-playgrounds):
the manifest, JSON-RPC and the \`playground/*\` methods as TypeScript types and as validators of
untrusted data, and the pure-data layer (items, snapshots, Markdown, ANSI). It imports nothing
and depends on nothing. \`@code-playgrounds/protocol\` is the package a language package's own
build and a program that reads items or snapshots install. Each module is a subpath
(\`@code-playgrounds/protocol/text\`); \`schemas/*.json\` are the JSON Schemas.

MIT OR Apache-2.0 (\`LICENSES/\`).
`,
  worker: `# @code-playgrounds/worker

\`serve()\` and \`stdioEndpoint()\`, for a language package's worker written in TypeScript
([code-playgrounds](https://github.com/playgroundkit/code-playgrounds)). Depends on
\`@code-playgrounds/protocol\`.

MIT OR Apache-2.0 (\`LICENSES/\`).
`,
  remote: `# @code-playgrounds/remote

The supervisor that runs a site's [code-playgrounds](https://github.com/playgroundkit/code-playgrounds)
engines on a server: a WebSocket endpoint, admission, limits, and a jail for each worker
(bubblewrap, a seccomp filter and cgroups; \`jail/seccomp-gen.c\` is the filter's source).
\`playgrounds-remote <engines-dir>… --sandbox bubblewrap|unsafe-process\` starts it;
\`docs/remote.md\` in the repository says how to run it, and its NixOS module is the supported
way. For operators only: no package a site installs depends on it.

AGPL-3.0-or-later (\`LICENSE\`): a network service owes its source to its users.
`,
}[id];
await writeFile(join(out, "README.md"), readmes);
