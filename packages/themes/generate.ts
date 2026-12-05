/**
 * Writes the preset files from `presets.ts` and `packages/core/tokens.ts`
 * (docs/plan.md D83): `css/<name>.css` for each preset and `css/all.css`.
 *
 *   node packages/themes/generate.ts          check them
 *   node packages/themes/generate.ts --write  rewrite them
 */
import { sameCss } from "../core/tokens-gen.ts";
import { allFile, PRESETS, presetFile } from "./theme.ts";

/** The files, by name under `css/`. */
export function files(): Record<string, string> {
  return {
    ...Object.fromEntries(PRESETS.map((p) => [`${p.name}.css`, presetFile(p)])),
    "all.css": allFile(),
  };
}

if (import.meta.main) {
  const { mkdirSync, readFileSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const dir = join(import.meta.dirname, "css");
  mkdirSync(dir, { recursive: true });
  for (const [name, css] of Object.entries(files())) {
    const path = join(dir, name);
    if (process.argv.includes("--write")) writeFileSync(path, css);
    else {
      let have = "";
      try {
        have = readFileSync(path, "utf8");
      } catch {}
      if (!sameCss(have, css)) {
        console.error(
          `packages/themes/css/${name} is not what generate.ts writes: run it with --write and nix fmt`,
        );
        process.exitCode = 1;
      }
    }
  }
}
