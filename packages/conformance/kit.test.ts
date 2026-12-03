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
  invalid: { text: "fine\n!wrong" },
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

  it("checks a change output on a document it cannot be produced from", async () => {
    const findings = await checkPackage(await echo(), options);
    expect(findings.map((f) => f.check)).toContain("server:js: lines on an invalid document");
    // A table of the broken text, with status ok, is what a host must not get.
    const dir = await echo((s) =>
      s.replace("if (bang >= 0)", 'if (bang >= 0 && m.params.trigger === "never")'),
    );
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL server:js: lines on an invalid document: answered ok/,
    );
    // An error with no reason is as little use.
    const silent = await echo((s) => s.replace('status: "error", items:', 'status: "error", why:'));
    expect(report(await checkPackage(silent, options))).toMatch(
      /FAIL server:js: lines on an invalid document: answered error with 0 items/,
    );
  });

  it("fails a grammar that differs from its manifest's sha256 (D51)", async () => {
    const dir = await echo();
    const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as {
      grammar: { path: string };
    };
    const path = join(dir, manifest.grammar.path);
    await writeFile(path, (await readFile(path, "utf8")).replace("echo", "ecHo"));
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL file echo\.tmLanguage\.json: its sha256 differs from the manifest's/,
    );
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

  it("checks a file in parts: each part, and the parts joined", { timeout: 120_000 }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "kit-"));
    await cp(fixture, dir, { recursive: true });
    await writeFile(join(dir, "big.wasm"), new Uint8Array(26 * 1024 * 1024));
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    for (const v of source.workers[0]?.variants ?? []) v.files.push("big.wasm");
    await assemble(dir, source);
    expect(report(await checkPackage(dir, options))).not.toContain("FAIL");
    await writeFile(join(dir, "big.wasm.part1"), "changed");
    expect(report(await checkPackage(dir, options))).toContain("FAIL file big.wasm.part1");
  });

  describe("an encoded file", () => {
    const PAD = "pad ".repeat(500);
    /** The echo package whose worker reads `data/pad.bin`, stored as gzip, before it starts. */
    async function withPad() {
      const dir = await mkdtemp(join(tmpdir(), "kit-"));
      await cp(fixture, dir, { recursive: true });
      await writeFile(join(dir, "data", "pad.bin"), PAD);
      const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
      for (const v of source.workers[0]?.variants ?? []) v.files.push("data/pad.bin");
      const server = (await readFile(join(dir, "server.js"), "utf8")).replace(
        'var started = fetch("data/greeting.txt").then(function (r) {\n  return r.text();\n});',
        `var started = fetch("data/pad.bin")
  .then(function (r) { return r.text(); })
  .then(function (t) {
    if (t !== ${JSON.stringify(PAD)}) throw new Error("pad.bin is not decoded");
    return fetch("data/greeting.txt");
  })
  .then(function (r) { return r.text(); });`,
      );
      await writeFile(join(dir, "server.js"), server);
      await assemble(dir, source);
      return dir;
    }

    it("passes, and the worker reads it decoded", async () => {
      const dir = await withPad();
      const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
      expect(manifest.workers[0].variants[0].files.at(-1)).toMatchObject({
        path: "data/pad.bin",
        encoding: "gzip",
        decoded: PAD.length,
      });
      expect(report(await checkPackage(dir, options))).not.toContain("FAIL");
    });

    it("fails when the manifest lists another decoded size", async () => {
      const dir = await withPad();
      const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
      manifest.workers[0].variants[0].files.at(-1).decoded = PAD.length + 1;
      await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
      expect(report(await checkPackage(dir, options))).toMatch(
        /FAIL file data\/pad\.bin: it decodes to 2000 bytes, the manifest lists 2001/,
      );
    });

    it("fails when a stored byte is changed", async () => {
      const dir = await withPad();
      const bytes = await readFile(join(dir, "data", "pad.bin"));
      bytes[12] = (bytes[12] ?? 0) ^ 1;
      await writeFile(join(dir, "data", "pad.bin"), bytes);
      expect(report(await checkPackage(dir, options))).toContain("FAIL file data/pad.bin");
    });
  });

  it("expects the status an example declares, ok by default", async () => {
    const wrong = await echo((s, source) => {
      source.examples[0] = { ...(source.examples[0] as object), status: "error" } as never;
      return s;
    });
    expect(report(await checkPackage(wrong, options))).toMatch(
      /FAIL server:js: Run on world: statuses run: ok, expected error/,
    );
    const right = await echo((s, source) => {
      source.examples[0] = { ...(source.examples[0] as object), status: "ok" } as never;
      return s;
    });
    expect(report(await checkPackage(right, options))).not.toContain("FAIL");
  });

  it("compares the text of every output Run produces, in order, with the expected text (D56)", async () => {
    const again = (expected: string) =>
      echo((server, source) => {
        const output = {
          id: "again",
          title: "Again",
          triggers: ["run"],
          kinds: ["text/plain"],
        } as never;
        source.outputs.unshift(output);
        return server
          .replace("var OUTPUTS = [", `var OUTPUTS = [${JSON.stringify(output)}, `)
          .replace(
            'if (m.params.output === "run")',
            'if (m.params.output === "again") return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [{ kind: "text/plain", data: "again\\n" }] } });\n    if (m.params.output === "run")',
          );
      }).then(async (dir) => {
        await writeFile(join(dir, "examples", "world.out"), expected);
        return report(await checkPackage(dir, options));
      });
    expect(await again("again\nhello, world\n")).not.toContain("FAIL");
    expect(await again("hello, world\n")).toMatch(/FAIL server:js: Run on world: printed/);
  });

  it("prints code as a block of its own", () => {
    expect(
      printedText([
        { kind: "text/x-ansi", data: { stream: "stdout", text: "out\n" } },
        {
          kind: "application/vnd.playground.code+json",
          data: { language: "text", text: "val x : int = 1" },
        },
        {
          kind: "application/vnd.playground.code+json",
          data: { language: "text", text: "val y : int = 2\n" },
        },
      ]),
    ).toBe("out\nval x : int = 1\nval y : int = 2\n");
  });

  it("fails a grammar the JavaScript regex engine cannot take", async () => {
    const dir = await echo();
    await writeFile(
      join(dir, "echo.tmLanguage.json"),
      JSON.stringify({
        name: "echo",
        scopeName: "source.echo",
        patterns: [{ match: "(unclosed", name: "x" }],
      }),
    );
    expect(report(await checkPackage(dir, options))).toMatch(/FAIL grammar: /);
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
