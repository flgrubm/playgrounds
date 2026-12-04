// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The engines directories a remote serves: each holds `<id>.<build>/` with a
 * `remote.json` (what the remote runs), the package's `manifest.json` and,
 * for a hosted worker, the package's files (docs/protocol.md §8.2). The
 * loader checks what the build hash promises: the directory's name, the
 * spec and the manifest's own bytes agree.
 */
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  checkRemoteSpec,
  formatIssues,
  type Manifest,
  manifestSchema,
  type RemoteSpec,
  remoteSpecSchema,
  sha256Hex,
  validate,
} from "../protocol/index.ts";

export interface Engine {
  id: string;
  build: string;
  dir: string;
  spec: RemoteSpec;
  manifest: Manifest;
}

const NAME = /^([a-z][a-z0-9-]{0,63})\.([0-9a-f]{64})$/;

/** Every engine under `dirs`, by `<id>.<build>`; the first directory that has one wins. Throws on one that is wrong. */
export async function loadEngines(dirs: readonly string[]): Promise<Map<string, Engine>> {
  const engines = new Map<string, Engine>();
  for (const root of dirs) {
    for (const entry of (await readdir(root, { withFileTypes: true })).sort((a, b) =>
      a.name < b.name ? -1 : 1,
    )) {
      const match = NAME.exec(entry.name);
      if (!entry.isDirectory() || !match || engines.has(entry.name)) continue;
      // Absolute: a jail starts in a directory of its own.
      const dir = join(resolve(root), entry.name);
      const [id, build] = [match[1] as string, match[2] as string];
      const read = async (file: string): Promise<Uint8Array> => {
        try {
          return await readFile(join(dir, file));
        } catch {
          throw new Error(`${dir}: no ${file}`);
        }
      };
      const manifestBytes = await read("manifest.json");
      if ((await sha256Hex(manifestBytes)) !== build)
        throw new Error(`${dir}: the sha256 of manifest.json is not the directory's build`);
      const manifest = validate(
        manifestSchema,
        JSON.parse(new TextDecoder().decode(manifestBytes)),
      );
      if (!manifest.ok) throw new Error(`${dir}/manifest.json:\n${formatIssues(manifest.issues)}`);
      const spec = validate(
        remoteSpecSchema,
        JSON.parse(new TextDecoder().decode(await read("remote.json"))),
      );
      if (!spec.ok) throw new Error(`${dir}/remote.json:\n${formatIssues(spec.issues)}`);
      if (manifest.value.id !== id)
        throw new Error(`${dir}: the manifest is for ${manifest.value.id}`);
      const problems = await checkRemoteSpec(manifest.value, build, spec.value);
      if (problems.length > 0) throw new Error(`${dir}/remote.json:\n${problems.join("\n")}`);
      engines.set(entry.name, { id, build, dir, spec: spec.value, manifest: manifest.value });
    }
  }
  return engines;
}
