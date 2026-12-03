import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Item } from "../protocol/index.ts";
import { discover, judgeCell, judgeSolution, judgeTemplate } from "./exercises.ts";

const verdicts = (...v: { name: string; ok: boolean; message?: string }[]): Item => ({
  kind: "application/vnd.playground.verdicts+json",
  data: v,
});
const diagnostics = (severity: number, message: string): Item => ({
  kind: "application/vnd.playground.diagnostics+json",
  data: [{ range: {}, severity, message }],
});

describe("discover", () => {
  it("finds cells and exercises, and leaves an exercise's files to it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "exercises-"));
    for (const path of [
      "a.ml",
      "notes.txt",
      "deep/b.ml",
      "ex/setup.ml",
      "ex/template.ml",
      "ex/solution.ml",
      "ex/tests.ml",
      "ex/helper.ml",
      "half/template.ml",
    ]) {
      await mkdir(join(dir, dirname(path)), { recursive: true });
      await writeFile(join(dir, path), "");
    }
    const found = await discover(dir, [".ml"]);
    expect(found.cells).toEqual(["a.ml", "deep/b.ml"]);
    expect(found.exercises.map((e) => e.path)).toEqual(["ex", "half"]);
    expect(found.exercises[0]?.files).toMatchObject({
      setup: "setup.ml",
      template: "template.ml",
      solution: "solution.ml",
      tests: "tests.ml",
    });
    expect(found.exercises[1]?.files["solution"]).toBeUndefined();
  });
});

describe("judging an answer", () => {
  it("accepts a clean cell and names an error or a warning", () => {
    expect(judgeCell({ status: "ok", items: [] })).toBeUndefined();
    expect(judgeCell({ status: "error", items: [diagnostics(1, "boom")] })).toMatch(/boom/);
    expect(judgeCell({ status: "ok", items: [diagnostics(2, "unused")] })).toMatch(/unused/);
    expect(judgeCell({ status: "ok", items: [diagnostics(3, "note")] })).toBeUndefined();
  });

  it("wants a template that compiles and fails every verdict", () => {
    const fails = verdicts({ name: "a", ok: false }, { name: "b", ok: false });
    expect(judgeTemplate({ status: "ok", items: [fails] })).toBeUndefined();
    expect(judgeTemplate({ status: "error", items: [fails, diagnostics(1, "syntax")] })).toMatch(
      /does not compile.*syntax/,
    );
    expect(
      judgeTemplate({
        status: "ok",
        items: [verdicts({ name: "a", ok: true }, { name: "b", ok: false })],
      }),
    ).toMatch(/passes 1 checks.*"a"/);
    expect(judgeTemplate({ status: "ok", items: [] })).toMatch(/no verdict/);
  });

  it("wants a solution that passes every verdict", () => {
    expect(
      judgeSolution({ status: "ok", items: [verdicts({ name: "a", ok: true })] }),
    ).toBeUndefined();
    expect(
      judgeSolution({
        status: "ok",
        items: [verdicts({ name: "a", ok: true }, { name: "b", ok: false, message: "got 1" })],
      }),
    ).toMatch(/fails 1 of 2.*b \(got 1\)/);
    expect(judgeSolution({ status: "ok", items: [] })).toMatch(/no verdict/);
    expect(
      judgeSolution({
        status: "error",
        items: [verdicts({ name: "a", ok: true }), diagnostics(1, "type")],
      }),
    ).toMatch(/type/);
  });
});
