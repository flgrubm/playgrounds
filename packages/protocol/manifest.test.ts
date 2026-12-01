import { describe, expect, it } from "vitest";
import { toyManifest } from "./fixtures.ts";
import { downloadSize, manifestSchema } from "./manifest.ts";
import { formatIssues, validate } from "./schema.ts";

// biome-ignore lint/suspicious/noExplicitAny: these tests break manifests on purpose, into shapes no type allows.
type Loose = any;

const check = (m: unknown): string => {
  const r = validate(manifestSchema, m);
  return r.ok ? "ok" : formatIssues(r.issues);
};

describe("manifest", () => {
  it("accepts the toy's", () => {
    expect(check(toyManifest())).toBe("ok");
  });

  it("ignores keys it does not know, so newer packages load", () => {
    expect(check({ ...toyManifest(), future: { anything: 1 } })).toBe("ok");
  });

  it("accepts a language's extra word characters", () => {
    expect(check({ ...toyManifest(), editor: { wordChars: "-'?" } })).toBe("ok");
  });

  it("sums a variant's compressed sizes", () => {
    const [wasm] = toyManifest().workers[0]?.variants ?? [];
    expect(wasm && downloadSize(wasm)).toBe(30400);
  });

  describe("a file in parts", () => {
    const h = (c: string) => c.repeat(64);
    const parted = (edit: (file: Loose) => void = () => {}) => {
      const m = toyManifest() as Loose;
      const file = m.workers[0].variants[0].files[1];
      Object.assign(file, {
        bytes: 100000,
        compressed: 30000,
        parts: [
          { path: "wasm/server.wasm.part0", hash: h("1"), bytes: 60000, compressed: 20000 },
          { path: "wasm/server.wasm.part1", hash: h("2"), bytes: 40000, compressed: 10000 },
        ],
      });
      edit(file);
      return m;
    };

    it("is accepted, and its download counts each byte once", () => {
      const m = parted();
      expect(check(m)).toBe("ok");
      expect(downloadSize(m.workers[0].variants[0])).toBe(30400);
    });

    it.each([
      ["parts whose bytes do not add up", (f: Loose) => (f.parts[1].bytes = 1), "do not add up"],
      [
        "parts whose compressed sizes do not add up",
        (f: Loose) => (f.parts[1].compressed = 1),
        "compressed",
      ],
      ["no parts", (f: Loose) => (f.parts = []), "parts is empty"],
      ["a part path used twice", (f: Loose) => (f.parts[1].path = f.parts[0].path), "share a path"],
      ["a part with the file's path", (f: Loose) => (f.parts[0].path = f.path), "own path"],
      ["a part path out of the package", (f: Loose) => (f.parts[0].path = "../x"), "path"],
      ["a part with a short hash", (f: Loose) => (f.parts[0].hash = "ab"), "hash"],
    ])("rejects %s", (_name, edit, expected) => {
      expect(check(parted(edit))).toContain(expected);
    });

    it("rejects a part path that another file uses", () => {
      const m = parted((f) => (f.parts[0].path = "wasm/server.js"));
      expect(check(m)).toContain("share a path");
    });

    it("rejects an entry stored in parts", () => {
      const m = parted();
      m.workers[0].variants[0].entry = "wasm/server.wasm";
      expect(check(m)).toContain("must be whole");
    });
  });

  it.each([
    ["a version it does not know", (m: Loose) => (m.manifest = 2), "manifest"],
    ["an id with capitals", (m: Loose) => (m.id = "OCaml"), "id"],
    ["a path out of the package", (m: Loose) => (m.grammar.path = "../x.json"), "grammar.path"],
    ["an absolute path", (m: Loose) => (m.grammar.path = "/x.json"), "grammar.path"],
    ["a URL as path", (m: Loose) => (m.grammar.path = "https://x/y.json"), "grammar.path"],
    ["a dot segment", (m: Loose) => (m.grammar.path = "a/./b.json"), "grammar.path"],
    [
      "an entry outside the files",
      (m: Loose) => (m.workers[0].variants[0].entry = "x.js"),
      "entry",
    ],
    ["a short hash", (m: Loose) => (m.workers[0].variants[0].files[0].hash = "ab"), "hash"],
    ["letters as word characters", (m: Loose) => (m.editor = { wordChars: "-a" }), "wordChars"],
    ["a space as a word character", (m: Loose) => (m.editor = { wordChars: "- " }), "wordChars"],
    [
      "a probe it does not know",
      (m: Loose) => (m.workers[0].variants[0].probes = ["warp"]),
      "probes",
    ],
    [
      "a policy it does not know",
      (m: Loose) => (m.workers[0].variants[0].policy = "none"),
      "policy",
    ],
    ["no variants", (m: Loose) => (m.workers[0].variants = []), "at least one variant"],
    ["no workers", (m: Loose) => (m.workers = []), "at least one worker"],
    ["two lsp workers", (m: Loose) => m.workers.push({ ...m.workers[0], id: "b" }), "at most one"],
    ["outputs nobody serves", (m: Loose) => (m.workers[0].serves = ["lsp"]), "no worker serves"],
    ["two outputs alike", (m: Loose) => m.outputs.push(m.outputs[0]), "share an id"],
    ["a kind it does not know", (m: Loose) => (m.outputs[0].kinds = ["text/rtf"]), "kinds"],
    ["a trigger it does not know", (m: Loose) => (m.outputs[0].triggers = ["save"]), "triggers"],
    ["a timeout of none", (m: Loose) => (m.outputs[0].timeoutMs = 0), "timeoutMs"],
  ])("refuses %s", (_, change, expected) => {
    const m = toyManifest();
    change(m);
    expect(check(m)).toContain(expected);
  });
});
