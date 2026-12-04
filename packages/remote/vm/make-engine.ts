// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Writes the hostile package as an engine (checks.remote-vm):
 *
 *   make-engine.ts <source-dir> <engines-dir> --worker <id> --command <json argv>
 *                  --closure <file of store paths> [--env <json>] [--limits <json>]
 *
 * The package's manifest lists the worker's entry by hash, so the entry is
 * made first, then the manifest, then the engine directory (`<id>.<build>/`).
 */
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { assemble, type ManifestSource } from "../../build/assemble.ts";
import { writeEngine } from "../../build/engines.ts";
import { type RemoteWorker, workerBuild } from "../../protocol/index.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    worker: { type: "string" },
    command: { type: "string" },
    closure: { type: "string" },
    env: { type: "string" },
    limits: { type: "string" },
  },
});
const [src, engines] = positionals;
if (!src || !engines || !values.worker || !values.command || !values.closure) {
  console.error(
    "usage: make-engine.ts <source-dir> <engines-dir> --worker … --command … --closure …",
  );
  process.exit(2);
}
const entry: RemoteWorker = {
  command: JSON.parse(values.command),
  closure: (await readFile(values.closure, "utf8")).split("\n").filter(Boolean),
  ...(values.env ? { env: JSON.parse(values.env) } : {}),
  ...(values.limits ? { limits: JSON.parse(values.limits) } : {}),
};
const dir = await mkdtemp(join(tmpdir(), "engine-src-"));
await cp(src, dir, { recursive: true });
const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
for (const worker of source.workers)
  if (worker.id === values.worker) worker.remote = { build: await workerBuild(entry) };
await writeFile(
  join(dir, "remote.json"),
  JSON.stringify({ remote: 1, workers: { [values.worker]: entry } }),
);
await assemble(dir, source);
const made = await writeEngine(dir, engines, { hosted: [], native: { [values.worker]: entry } });
console.log(made.dir);
