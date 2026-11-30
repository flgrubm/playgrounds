/**
 * `node packages/conformance/cli.ts <package-dir> [options.json]`: checks a
 * built language package (./kit.ts) and exits 1 if anything failed. Nix's
 * `lib.checkLanguage` runs this.
 */
import { readFile } from "node:fs/promises";
import { checkPackage, type KitOptions, report } from "./kit.ts";

const [dir, optionsFile] = process.argv.slice(2);
if (!dir) {
  console.error("usage: cli.ts <package-dir> [options.json]");
  process.exit(2);
}
const options = optionsFile ? (JSON.parse(await readFile(optionsFile, "utf8")) as KitOptions) : {};
const findings = await checkPackage(dir, options);
console.log(report(findings));
process.exit(findings.every((f) => f.ok) ? 0 : 1);
