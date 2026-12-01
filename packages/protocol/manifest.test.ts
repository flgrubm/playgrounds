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
