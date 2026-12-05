/**
 * Release notes from the change fragments in `changes/` (docs/plan.md D82):
 * each `changes/<slug>.md` has front matter `audience: sites | languages |
 * operators` and `kind: breaking | feature | fix`, then the text.
 *
 *   node packages/build/release-notes.ts <version> [--fold]
 *
 * Prints the notes, grouped by audience and, in each, breaking changes first.
 * A breaking change links to `docs/migrating.md`. `--fold` also prepends the
 * notes to `CHANGES.md` and removes the fragments.
 */
import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const audiences = ["sites", "languages", "operators"] as const;
export const kinds = ["breaking", "feature", "fix"] as const;

export interface Fragment {
  slug: string;
  audience: (typeof audiences)[number];
  kind: (typeof kinds)[number];
  text: string;
}

const titles = { sites: "Sites", languages: "Language packages", operators: "Operators" };
const headings = { breaking: "Breaking", feature: "Features", fix: "Fixes" };

/** One fragment's front matter and text; throws on a missing or unknown field. */
export function parseFragment(slug: string, source: string): Fragment {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source);
  if (!match) throw new Error(`${slug}: no front matter`);
  const fields = Object.fromEntries(
    (match[1] ?? "").split("\n").map((line) => {
      const [key, ...rest] = line.split(":");
      return [key?.trim(), rest.join(":").trim()];
    }),
  ) as Record<string, string | undefined>;
  const audience = audiences.find((a) => a === fields["audience"]);
  const kind = kinds.find((k) => k === fields["kind"]);
  if (!audience) throw new Error(`${slug}: audience must be one of ${audiences.join(", ")}`);
  if (!kind) throw new Error(`${slug}: kind must be one of ${kinds.join(", ")}`);
  const text = (match[2] ?? "").trim();
  if (!text) throw new Error(`${slug}: no text`);
  return { slug, audience, kind, text };
}

/** The notes of a release, as Markdown. */
export function renderNotes(version: string, fragments: Fragment[]): string {
  const out = [`## ${version}`];
  for (const audience of audiences) {
    const mine = fragments.filter((f) => f.audience === audience);
    if (mine.length === 0) continue;
    out.push("", `### ${titles[audience]}`);
    for (const kind of kinds) {
      const these = mine
        .filter((f) => f.kind === kind)
        .sort((a, b) => a.slug.localeCompare(b.slug));
      if (these.length === 0) continue;
      out.push("", `#### ${headings[kind]}`, "");
      for (const f of these) {
        const link = kind === "breaking" ? " ([migrating](docs/migrating.md))" : "";
        out.push(`- ${f.text.replace(/\n+/g, " ")}${link}`);
      }
    }
  }
  if (out.length === 1) out.push("", "No changes for users of the packages.");
  return `${out.join("\n")}\n`;
}

export async function readFragments(dir: string): Promise<Fragment[]> {
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => f.endsWith(".md") && f !== "README.md");
  return Promise.all(
    files.map(async (f) => parseFragment(f.slice(0, -3), await readFile(join(dir, f), "utf8"))),
  );
}

if (import.meta.main) {
  const [version] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!version) {
    console.error("usage: release-notes.ts <version> [--fold]");
    process.exit(2);
  }
  const root = join(import.meta.dirname, "..", "..");
  const dir = join(root, "changes");
  const fragments = await readFragments(dir);
  const notes = renderNotes(version, fragments);
  process.stdout.write(notes);
  if (process.argv.includes("--fold")) {
    const file = join(root, "CHANGES.md");
    const before = existsSync(file) ? await readFile(file, "utf8") : "# Changes\n";
    const [title = "# Changes", ...rest] = before.split("\n");
    await writeFile(file, `${title}\n\n${notes}${rest.join("\n")}`);
    for (const f of fragments) await rm(join(dir, `${f.slug}.md`));
  }
}
