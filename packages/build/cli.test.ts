import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble, type ManifestSource } from "./assemble.ts";
import { run } from "./cli.ts";

/** The echo package, with a terminator, and an exercise beside it. */
async function setup() {
  const pkg = await mkdtemp(join(tmpdir(), "cli-"));
  await cp(join(import.meta.dirname, "..", "conformance", "fixtures", "echo"), pkg, {
    recursive: true,
  });
  const source = JSON.parse(await readFile(join(pkg, "source.json"), "utf8")) as ManifestSource;
  (source as { document?: unknown }).document = { terminator: ";;" };
  await assemble(pkg, source);
  const exercise = await mkdtemp(join(tmpdir(), "cli-exercise-"));
  await mkdir(exercise, { recursive: true });
  for (const [name, text] of Object.entries({
    "setup.echo": "S\n",
    "prelude.echo": "P\n",
    "template.echo": "gap\n",
    "solution.echo": "done\n",
  }))
    await writeFile(join(exercise, name), text);
  return { pkg, exercise };
}

const capture = () => {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) }, out, err };
};

describe("the playgrounds command", () => {
  it("composes an exercise's document as a host sends it", async () => {
    const { pkg, exercise } = await setup();
    const a = capture();
    expect(await run(["compose", pkg, "--exercise", exercise, "--json"], a.io)).toBe(0);
    expect(JSON.parse(a.out.join(""))).toEqual({
      text: "S\n;;\nP\n;;\ngap\n",
      firstLine: 4,
      codeStart: 10,
    });
    const b = capture();
    expect(await run(["compose", pkg, "--exercise", exercise, "--part", "solution"], b.io)).toBe(0);
    expect(b.out.join("")).toContain("S\n;;\nP\n;;\ndone\n");
    expect(b.out.join("")).toContain("the code starts at line 4");
  });

  it("composes from files", async () => {
    const { pkg, exercise } = await setup();
    const a = capture();
    const code = join(exercise, "solution.echo");
    expect(
      await run(
        ["compose", pkg, "--code", code, "--prelude", join(exercise, "prelude.echo")],
        a.io,
      ),
    ).toBe(0);
    expect(a.out.join("")).toContain("P\n;;\ndone\n");
  });

  it("checks a package, and says what is wrong with the usage", { timeout: 60_000 }, async () => {
    const { pkg } = await setup();
    const a = capture();
    expect(await run(["check", pkg], a.io)).toBe(0);
    expect(a.out.join("")).toContain("ok   manifest");
    const b = capture();
    expect(await run(["check"], b.io)).toBe(2);
    expect(b.err.join("")).toContain("usage: playgrounds");
    const c = capture();
    expect(await run(["frobnicate"], c.io)).toBe(2);
    expect(c.err.join("")).toContain("unknown command frobnicate");
    const d = capture();
    expect(await run(["exercises", pkg, pkg, "--mode", "both"], d.io)).toBe(2);
  });
});
