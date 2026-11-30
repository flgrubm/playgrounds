import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble, type ManifestSource } from "../build/assemble.ts";
import { checkPackage, printedText, report } from "./kit.ts";

const fixture = join(import.meta.dirname, "fixtures", "echo");

/** A copy of the echo package, changed by `edit`, assembled. */
async function echo(edit: (server: string, source: ManifestSource) => string = (s) => s) {
  const dir = await mkdtemp(join(tmpdir(), "kit-"));
  await cp(fixture, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  const server = edit(await readFile(join(dir, "server.js"), "utf8"), source);
  await writeFile(join(dir, "server.js"), server);
  await assemble(dir, source);
  return dir;
}

const options = {
  diagnostic: { text: "fine\n!wrong" },
  hover: { text: "abc", line: 0, character: 1, contains: "3 characters" },
  completion: { text: "", line: 0, character: 0, label: "shout" },
  patienceMs: 5000,
};

describe("the conformance kit", () => {
  it("passes a package written by hand, without a library", async () => {
    const findings = await checkPackage(await echo(), options);
    expect(report(findings)).not.toContain("FAIL");
    expect(findings.map((f) => f.check)).toContain("server:js: run on world");
  });

  it("fails a worker that reaches for the network", async () => {
    const dir = await echo((s) => `fetch("https://example.org/").catch(function () {});\n${s}`);
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL server:js: no requests: tried https:\/\/example.org\//,
    );
  });

  it("fails a wrong output, an undeclared kind, and a capability unlike the manifest", async () => {
    const dir = await echo((s, source) => {
      source.outputs[1] = {
        ...source.outputs[1],
        title: "Renamed",
      } as ManifestSource["outputs"][number];
      return s
        .replace("text: text }", 'text: text + "!" }')
        .replace('kind: "text/plain", data: greeting', 'kind: "image/svg+xml", data: greeting');
    });
    const text = report(await checkPackage(dir, options));
    expect(text).toContain(
      "FAIL server:js: initialize: the playground capability's outputs differ",
    );
    expect(text).toMatch(/FAIL server:js: run on world: .*image\/svg\+xml/);
  });

  it("fails a file changed after assembly, and an entry that throws", async () => {
    const dir = await echo((s) => `throw new Error("no luck");\n${s}`);
    await writeFile(join(dir, "data", "greeting.txt"), "changed");
    const text = report(await checkPackage(dir, options));
    expect(text).toContain("FAIL file data/greeting.txt");
    expect(text).toMatch(/FAIL server:js: start: [\s\S]*no luck/);
  });

  it("prints text as the host shows it", () => {
    expect(
      printedText([
        { kind: "text/plain", data: "a", id: "p" },
        { kind: "text/x-ansi", data: { stream: "stdout", text: "b" } },
        { kind: "text/plain", data: "A", id: "p", op: "replace" },
        { kind: "application/vnd.playground.table+json", data: { columns: [], rows: [] } },
        { kind: "text/plain", data: "c", id: "q" },
        { kind: "text/plain", data: null, id: "q", op: "clear" },
      ]),
    ).toBe("Ab");
  });
});
