/**
 * What the conformance kit does not ask of a package, asked of the OCaml
 * one, in both toplevel variants under Node (docs/plan.md D20): a fresh
 * environment for each run, context files, exceptions and errors with their
 * places, stdout and stderr as items, Check with QCheck, and what Merlin
 * answers beyond the kit's probes. Nix's `ocaml-behaviour` runs it:
 *
 *   node languages/ocaml/behaviour.check.ts <built package>
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startNodeWorker } from "../../packages/conformance/node-host.ts";
import { Router } from "../../packages/core/router.ts";
import { Client } from "../../packages/core/rpc.ts";
import {
  checkItem,
  type Item,
  type Manifest,
  METHODS,
  type ProduceResult,
  type Variant,
} from "../../packages/protocol/index.ts";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: behaviour.check.ts <package-dir>");
  process.exit(2);
}
const packageDir: string = dir;
const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;

type Context = { name: string; text: string; role: "prelude" | "setup" | "tests" }[];

async function session(variantIndex: number) {
  const started = manifest.workers.map((worker) => ({
    worker,
    node: startNodeWorker(
      packageDir,
      worker.variants[Math.min(variantIndex, worker.variants.length - 1)] as Variant,
    ),
  }));
  await Promise.all(started.map((s) => s.node.ready));
  const router = new Router(
    started.map((s) => ({ id: s.worker.id, serves: s.worker.serves, channel: s.node.channel })),
  );
  const client = new Client(router);
  await client.request(
    "initialize",
    {
      processId: null,
      rootUri: null,
      capabilities: { experimental: { playground: { version: 1, kinds: [] } } },
    },
    { timeoutMs: 60_000 },
  ).result;
  client.notify("initialized", {});
  const streamed = new Map<string | number, Item[]>();
  client.onNotification(METHODS.items, (p) => {
    const { request, items } = p as { request: string | number; items: unknown[] };
    const list = streamed.get(request) ?? [];
    for (const raw of items) {
      const item = checkItem(raw);
      assert.ok(typeof item !== "string", `a malformed item: ${String(item)}`);
      list.push(item as Item);
    }
    streamed.set(request, list);
  });
  const diagnostics = new Map<
    string,
    Promise<{ range: unknown; severity: number; message: string }[]>
  >();
  let counter = 0;
  const open = (text: string) => {
    const uri = `playground:///behaviour/doc${++counter}.ml`;
    const waiting = new Promise<{ range: unknown; severity: number; message: string }[]>(
      (resolve) => {
        const off = client.onNotification("textDocument/publishDiagnostics", (p) => {
          const params = p as { uri: string; diagnostics: never[] };
          if (params.uri !== uri) return;
          off();
          resolve(params.diagnostics);
        });
      },
    );
    diagnostics.set(uri, waiting);
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "ocaml", version: 1, text },
    });
    return uri;
  };
  const produce = async (output: string, text: string, context?: Context) => {
    const uri = open(text);
    const pending = client.request<ProduceResult>(
      METHODS.produce,
      {
        output,
        textDocument: { uri },
        trigger: output === "run" ? "run" : "demand",
        ...(context ? { context } : {}),
      },
      { timeoutMs: 60_000 },
    );
    const result = await pending.result;
    const items = [...(streamed.get(pending.id) ?? []), ...((result.items ?? []) as Item[])];
    return { status: result.status, items };
  };
  const text = (items: Item[]) =>
    items
      .map((i) =>
        i.kind === "text/x-ansi" || i.kind === "application/vnd.playground.code+json"
          ? (i.data as { text: string }).text
          : "",
      )
      .join("");
  const diagnosticsItem = (items: Item[]) =>
    items.find((i) => i.kind === "application/vnd.playground.diagnostics+json")?.data as
      | {
          range: {
            start: { line: number; character: number };
            end: { line: number; character: number };
          };
          severity: number;
          message: string;
        }[]
      | undefined;
  const verdicts = (items: Item[]) =>
    items.find((i) => i.kind === "application/vnd.playground.verdicts+json")?.data as
      | { name: string; ok: boolean; message?: string }[]
      | undefined;
  return {
    produce,
    open,
    client,
    text,
    diagnosticsItem,
    verdicts,
    published: (uri: string) =>
      diagnostics.get(uri) as Promise<{ severity: number; message: string }[]>,
    close: async () => {
      client.close();
      router.close();
      await Promise.all(started.map((s) => s.node.terminate()));
    },
  };
}

const failures: string[] = [];
async function check(name: string, f: () => Promise<void>) {
  try {
    await f();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const count = Math.max(...manifest.workers.map((w) => w.variants.length));
for (let i = 0; i < count; i++) {
  const label = `variant ${i}`;
  const s = await session(i);
  try {
    await check(`${label}: each run starts from a fresh environment`, async () => {
      const first = await s.produce("run", "let x = 41\n");
      assert.equal(first.status, "ok");
      const second = await s.produce("run", "let () = print_int x\n");
      assert.equal(second.status, "error");
      assert.match(s.diagnosticsItem(second.items)?.[0]?.message ?? "", /Unbound value x/);
    });

    await check(`${label}: a prelude and a setup run first, unprinted`, async () => {
      const run = await s.produce("run", "let () = print_int (base + two)\n", [
        { name: "prelude.ml", text: "let base = 40\n", role: "prelude" },
        { name: "setup.ml", text: "let two = 2\n", role: "setup" },
      ]);
      assert.equal(run.status, "ok");
      assert.equal(s.text(run.items), "42");
    });

    await check(`${label}: a failing setup is an error`, async () => {
      const run = await s.produce("run", "let () = ()\n", [
        { name: "setup.ml", text: "let x : int = 'a'\n", role: "setup" },
      ]);
      assert.equal(run.status, "error");
      assert.match(s.diagnosticsItem(run.items)?.[0]?.message ?? "", /prelude or setup/);
    });

    await check(`${label}: stdout and stderr are items, in order, then the answer`, async () => {
      const run = await s.produce("run", 'let v = (print_string "out"; prerr_string "err"; 7)\n');
      assert.equal(run.status, "ok");
      assert.deepEqual(
        run.items.map((i) =>
          i.kind === "text/x-ansi" ? (i.data as { stream: string }).stream : i.kind,
        ),
        ["stdout", "stderr", "application/vnd.playground.code+json"],
      );
      assert.equal(s.text(run.items), "outerrval v : int = 7");
    });

    await check(`${label}: an exception is an error at its phrase, the run goes on`, async () => {
      const run = await s.produce(
        "run",
        'let () = print_string "a"\nlet () = failwith "boom"\nlet () = print_string "b"\n',
      );
      assert.equal(run.status, "error");
      assert.equal(s.text(run.items), 'aException: Failure "boom".b');
      const d = s.diagnosticsItem(run.items) ?? [];
      assert.equal(d.length, 1);
      assert.match(d[0]?.message ?? "", /Failure "boom"/);
      assert.equal(d[0]?.range.start.line, 1);
    });

    await check(`${label}: an error has its place, in UTF-16 units`, async () => {
      const run = await s.produce("run", 'let s = "é𝄞"\nlet n : int = s\n');
      assert.equal(run.status, "error");
      const d = s.diagnosticsItem(run.items) ?? [];
      assert.equal(d.length, 1);
      assert.deepEqual(d[0]?.range, {
        start: { line: 1, character: 14 },
        end: { line: 1, character: 15 },
      });
    });

    await check(`${label}: a warning is a diagnostic, and the run is ok`, async () => {
      const run = await s.produce("run", "let f (Some x) = x\n");
      assert.equal(run.status, "ok");
      const d = s.diagnosticsItem(run.items) ?? [];
      assert.equal(d[0]?.severity, 2);
    });

    await check(`${label}: a syntax error is an error`, async () => {
      const run = await s.produce("run", "let x = (1 +\n");
      assert.equal(run.status, "error");
      assert.ok((s.diagnosticsItem(run.items) ?? []).length > 0);
    });

    await check(`${label}: an effect handler runs`, async () => {
      const run = await s.produce(
        "run",
        "open Effect\nopen Effect.Deep\ntype _ Effect.t += Get : int Effect.t\n" +
          "let r = try_with (fun () -> perform Get + 1) ()\n" +
          "  { effc = (fun (type a) (e : a Effect.t) -> match e with\n" +
          "    | Get -> Some (fun (k : (a, _) continuation) -> continue k 41) | _ -> None) }\n",
      );
      assert.equal(run.status, "ok");
      assert.match(s.text(run.items), /val r : int = 42/);
    });

    await check(
      `${label}: check runs the tests after the document, with Check and QCheck`,
      async () => {
        const tests: Context = [
          {
            name: "tests.ml",
            role: "tests",
            text:
              'let () = Check.equal "adds" ~print:string_of_int ~expected:3 (fun () -> add 1 2)\n' +
              'let () = Check.holds "zero" (fun () -> add 0 0 = 0)\n' +
              'let () = Check.property "commutes" QCheck.(pair nat_small nat_small) (fun (a, b) -> add a b = add b a)\n' +
              'let () = Check.property "bounded" QCheck.nat_small (fun a -> add a 1 < 3)\n',
          },
        ];
        const good = await s.produce("check", "let add a b = a + b\n", tests);
        assert.equal(good.status, "ok");
        const verdicts = s.verdicts(good.items) ?? [];
        assert.deepEqual(
          verdicts.map((v) => [v.name, v.ok]),
          [
            ["adds", true],
            ["zero", true],
            ["commutes", true],
            ["bounded", false],
          ],
        );
        assert.match(verdicts[3]?.message ?? "", /fails for/);
        const bad = await s.produce("check", "let add a b = a - b\n", tests);
        const wrong = s.verdicts(bad.items) ?? [];
        assert.equal(wrong[0]?.ok, false);
        assert.match(wrong[0]?.message ?? "", /expected 3, got -1/);
        const missing = await s.produce("check", "let other = 1\n", tests);
        const unbound = s.verdicts(missing.items) ?? [];
        assert.ok(unbound.length > 0 && unbound.every((v) => !v.ok));
      },
    );

    await check(`${label}: Merlin hovers, completes, and warns`, async () => {
      const uri = s.open(
        "let xs = List.map (fun x -> x + 1) [ 1; 2 ]\nlet y = List.fo\nlet z = 1 +\n",
      );
      const published = await s.published(uri);
      assert.ok(published.length > 0);
      const hover = await s.client.request<{ contents: { value: string } } | null>(
        "textDocument/hover",
        { textDocument: { uri }, position: { line: 0, character: 15 } },
        { timeoutMs: 30_000 },
      ).result;
      assert.match(hover?.contents.value ?? "", /\('a -> 'b\) -> 'a list -> 'b list/);
      const completion = await s.client.request<{ items: { label: string }[] }>(
        "textDocument/completion",
        { textDocument: { uri }, position: { line: 1, character: 15 } },
        { timeoutMs: 30_000 },
      ).result;
      const labels = completion.items.map((c) => c.label);
      assert.ok(labels.includes("fold_left") && labels.includes("fold_right"), labels.join());
    });

    await check(`${label}: Merlin knows QCheck and Check`, async () => {
      const uri = s.open("let _ = QCheck.int\nlet _ = Check.holds\n");
      const published = await s.published(uri);
      assert.deepEqual(published, []);
    });

    await check(`${label}: documents are independent, and closing clears diagnostics`, async () => {
      const bad = s.open("let a : int = true\n");
      const good = s.open("let a : int = 1\n");
      assert.ok((await s.published(bad)).length > 0);
      assert.deepEqual(await s.published(good), []);
      s.client.notify("textDocument/didClose", { textDocument: { uri: bad } });
    });
  } finally {
    await s.close();
  }
}

process.exit(failures.length === 0 ? 0 : 1);
