/**
 * What `lib.checkLanguageInputs` runs (modules/language-lib.nix, docs/plan.md
 * D77): reads the derivation files named in DRVS and everything they name, down
 * to the source trees they copied at evaluation, and fails if a copy of this
 * framework's repository among them holds a file under packages/ outside the
 * allowed prefixes. Nothing is built: a derivation file's closure is the
 * derivations it needs and its sources. A source tree is a copy of the
 * framework when it holds packages/protocol/index.ts, which everything that
 * builds a package reads.
 *
 *   node language-inputs.ts <allowed.json>   (DRVS: the .drv paths, space separated)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const allowed: string[] = JSON.parse(readFileSync(process.argv[2] ?? "", "utf8"));
const start = (process.env["DRVS"] ?? "").split(/\s+/).filter(Boolean);
const storePath = /\/nix\/store\/[0-9a-df-np-sv-z]{32}-[^"/\\]+/g;

// Every store path a derivation file mentions, and the derivations among them, followed.
const drvs = new Set<string>();
const mentioned = new Set<string>();
const todo = [...start];
for (let drv = todo.pop(); drv !== undefined; drv = todo.pop()) {
  if (drvs.has(drv)) continue;
  drvs.add(drv);
  for (const path of readFileSync(drv, "utf8").match(storePath) ?? []) {
    if (path.endsWith(".drv")) todo.push(path);
    else mentioned.add(path);
  }
}

const isFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};
const isDirectory = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );

let copies = 0;
const stray = new Set<string>();
for (const tree of mentioned) {
  if (!isDirectory(tree) || !isFile(join(tree, "packages", "protocol", "index.ts"))) continue;
  copies++;
  for (const path of walk(join(tree, "packages"))) {
    const file = relative(tree, path);
    if (!allowed.some((prefix) => file.startsWith(prefix))) stray.add(file);
  }
}

console.log(`${drvs.size} derivations, ${copies} copies of the framework`);
if (copies === 0) {
  console.error("no copy of the framework among the inputs: the check reads nothing");
  process.exit(1);
}
if (stray.size > 0) {
  console.error(`a derivation depends on framework files outside ${allowed.join(", ")}:`);
  for (const file of [...stray].sort().slice(0, 40)) console.error(`  ${file}`);
  process.exit(1);
}
