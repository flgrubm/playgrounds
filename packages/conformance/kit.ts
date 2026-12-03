/**
 * The conformance kit (docs/plan.md D20, docs/protocol.md): checks a built
 * language package as a host will use it, in every variant, under Node.js.
 *
 *   1. the manifest against its schema;
 *   2. every file: present, its size and sha256 as listed (a file in parts: each
 *      part, and the parts joined; an encoded file: its decoded size too);
 *   3. initialize, and the playground capability equal to the manifest's outputs;
 *   4. diagnostics, hover and completion, where the server offers them;
 *   5. every output on every example, every item valid for its kind, and
 *      the text (text, ANSI and code items) of the outputs Run produces, in
 *      order, equal to its `expected` file, each with the status the example
 *      declares (default ok);
 *      Given `invalid`, each `change` output also answers a document it cannot be
 *      produced from with status `error` and its reason (docs/protocol.md §5.2);
 *   6. cancellation: an answer (or RequestCancelled) soon after a cancel,
 *      or else a worker the host would restart, which is said, not failed;
 *   7. no request outside the package's files, ever.
 *
 * `Probes` the Node.js running it lacks skip that variant, with a note.
 */
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { decodeBlob } from "../core/encoding.ts";
import { type Grammar, Highlighter } from "../core/highlight.ts";
import { applyItems, streamedItems } from "../core/items.ts";
import { Client, RpcError, Timeout } from "../core/rpc.ts";
import { Router } from "../core/router.ts";
import {
  checkItem,
  ErrorCodes,
  formatIssues,
  type Item,
  type Manifest,
  manifestSchema,
  METHODS,
  type OutputDecl,
  type ProduceResult,
  type Trigger,
  type Variant,
  validate,
} from "../protocol/index.ts";
import { type Finding, hasProbe, report } from "./findings.ts";
import { startNodeWorker } from "./node-host.ts";

export { type Finding, hasProbe, report };

/** Optional probes of editor features, from the package's own sources. */
export interface KitOptions {
  /** A document the server must report at least one diagnostic for. */
  diagnostic?: { text: string };
  /** A position whose hover must contain `contains`. */
  hover?: { text: string; line: number; character: number; contains: string };
  /** A position whose completion must include `label`. */
  completion?: { text: string; line: number; character: number; label: string };
  /**
   * A document that no output can be produced from (it does not parse): every
   * output with the `change` trigger must answer it with status `error` and
   * items saying why (docs/protocol.md §5.2). What cannot be produced differs by
   * package, so the package names it.
   */
  invalid?: { text: string };
  /** Per-request patience, ms; a package's own timeouts apply on top. */
  patienceMs?: number;
}

const TEXT_KINDS = new Set(["text/plain", "text/x-ansi", "application/vnd.playground.code+json"]);

/**
 * The text an output's items print, in order, replaced and cleared as the host
 * does: plain and ANSI text, and code, which is a block of its own (it ends
 * its line).
 */
export function printedText(items: Item[]): string {
  return applyItems([], items)
    .filter((i) => TEXT_KINDS.has(i.kind))
    .map((i) => {
      if (i.kind === "text/plain") return String(i.data);
      const { text } = i.data as { text: string };
      return i.kind === "text/x-ansi" || text.endsWith("\n") ? text : `${text}\n`;
    })
    .join("");
}

export async function checkPackage(dir: string, options: KitOptions = {}): Promise<Finding[]> {
  const findings: Finding[] = [];
  const note = (check: string, ok: boolean, message?: string) =>
    findings.push(message === undefined ? { check, ok } : { check, ok, message });

  // 1. The manifest.
  let manifest: Manifest;
  try {
    const raw: unknown = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
    const result = validate(manifestSchema, raw);
    if (!result.ok) {
      note("manifest", false, formatIssues(result.issues));
      return findings;
    }
    manifest = result.value;
    note("manifest", true);
  } catch (error) {
    note("manifest", false, String(error));
    return findings;
  }

  // 2. The files.
  const paths = new Set<string>([manifest.grammar.path]);
  for (const r of manifest.renderers ?? []) paths.add(r.module);
  for (const e of manifest.examples) {
    paths.add(e.path);
    if (e.expected) paths.add(e.expected);
  }
  let filesOk = true;
  for (const worker of manifest.workers)
    for (const variant of worker.variants)
      for (const file of variant.files) {
        try {
          // A file in parts: each part, then the whole they make, as a host joins it.
          // The stored bytes are checked here; an encoded file's decoded size below.
          const pieces = file.parts ?? [file];
          const chunks = await Promise.all(pieces.map((p) => readFile(join(dir, p.path))));
          for (const [i, chunk] of chunks.entries()) {
            const piece = pieces[i] as { path: string; hash: string; bytes: number };
            if (
              chunk.byteLength !== piece.bytes ||
              createHash("sha256").update(chunk).digest("hex") !== piece.hash
            ) {
              filesOk = false;
              note(`file ${piece.path}`, false, "its size or sha256 differs from the manifest's");
            }
          }
          if (file.parts) {
            const whole = Buffer.concat(chunks);
            if (
              whole.byteLength !== file.bytes ||
              createHash("sha256").update(whole).digest("hex") !== file.hash
            ) {
              filesOk = false;
              note(
                `file ${file.path}`,
                false,
                "the parts joined differ from the manifest's size or sha256",
              );
            }
          }
          // An encoded file: decoded as a host does, to the size the manifest lists.
          if (file.encoding) {
            const decoded = await decodeBlob(new Blob(chunks), file.encoding, "");
            if (decoded.size !== file.decoded) {
              filesOk = false;
              note(
                `file ${file.path}`,
                false,
                `it decodes to ${decoded.size} bytes, the manifest lists ${file.decoded}`,
              );
            }
          }
        } catch {
          filesOk = false;
          note(`file ${file.path}`, false, "missing");
        }
      }
  for (const path of paths) {
    if (!(await stat(join(dir, path)).catch(() => undefined))) {
      filesOk = false;
      note(`file ${path}`, false, "missing");
    }
  }
  // The grammar and renderer modules the page fetches itself, by their hashes (D51).
  const hashed = [
    { path: manifest.grammar.path, hash: manifest.grammar.hash },
    ...(manifest.renderers ?? []).map((r) => ({ path: r.module, hash: r.hash })),
  ];
  for (const { path, hash } of hashed) {
    if (hash === undefined) continue;
    const bytes = await readFile(join(dir, path)).catch(() => undefined);
    if (bytes && createHash("sha256").update(bytes).digest("hex") !== hash) {
      filesOk = false;
      note(`file ${path}`, false, "its sha256 differs from the manifest's");
    }
  }
  if (filesOk) note("files", true);
  try {
    const grammar = JSON.parse(await readFile(join(dir, manifest.grammar.path), "utf8")) as {
      scopeName?: unknown;
    };
    note(
      "grammar",
      grammar.scopeName === manifest.grammar.scopeName,
      grammar.scopeName === manifest.grammar.scopeName
        ? undefined
        : `its scopeName is ${String(grammar.scopeName)}, the manifest says ${manifest.grammar.scopeName}`,
    );
    // Pages highlight with Shiki's JavaScript regex engine: every rule must
    // translate, and every example tokenize.
    const highlighter = new Highlighter([grammar as Grammar], { strict: true });
    for (const example of manifest.examples)
      highlighter.tokenize(
        (grammar as Grammar).name,
        await readFile(join(dir, example.path), "utf8"),
      );
    note("grammar in the JavaScript regex engine", true);
  } catch (error) {
    note("grammar", false, String(error));
  }

  // 3–7, for each variant: variant i of every worker (the last one if a worker has fewer).
  const count = Math.max(...manifest.workers.map((w) => w.variants.length));
  for (let i = 0; i < count; i++) {
    const chosen = manifest.workers.map((w) => ({
      worker: w,
      variant: w.variants[Math.min(i, w.variants.length - 1)] as Variant,
    }));
    const label = chosen.map((c) => `${c.worker.id}:${c.variant.runtime}`).join("+");
    const missing = chosen.flatMap((c) => (c.variant.probes ?? []).filter((p) => !hasProbe(p)));
    if (missing.length > 0) {
      note(`variant ${label}`, true, `skipped: this Node.js lacks ${missing.join(", ")}`);
      continue;
    }
    await checkVariant(dir, manifest, chosen, label, options, note);
  }
  return findings;
}

async function checkVariant(
  dir: string,
  manifest: Manifest,
  chosen: { worker: Manifest["workers"][number]; variant: Variant }[],
  label: string,
  options: KitOptions,
  note: (check: string, ok: boolean, message?: string) => void,
): Promise<void> {
  const patience = options.patienceMs ?? 60_000;
  const started = chosen.map((c) => ({ ...c, node: startNodeWorker(dir, c.variant) }));
  const at = (check: string) => `${label}: ${check}`;
  try {
    try {
      await Promise.all(started.map((s) => s.node.ready));
      note(at("start"), true);
    } catch (error) {
      note(at("start"), false, String(error));
      return;
    }
    const router = new Router(
      started.map((s) => ({ id: s.worker.id, serves: s.worker.serves, channel: s.node.channel })),
    );
    const client = new Client(router);
    const malformed: string[] = [];
    client.onMalformed = (r) => malformed.push(r);
    router.onMalformed = (w, r) => malformed.push(`${w}: ${r}`);

    // 3. initialize.
    const init = await client
      .request<{
        capabilities?: {
          hoverProvider?: unknown;
          completionProvider?: unknown;
          experimental?: { playground?: { version?: unknown; outputs?: unknown } };
        };
      }>(
        "initialize",
        {
          processId: null,
          rootUri: null,
          capabilities: { experimental: { playground: { version: 1, kinds: [] } } },
        },
        { timeoutMs: patience },
      )
      .result.catch((error: unknown) => {
        note(at("initialize"), false, String(error));
        return undefined;
      });
    if (!init) return;
    const playground = init.capabilities?.experimental?.playground;
    if (manifest.outputs.length === 0 && playground === undefined) note(at("initialize"), true);
    else if (playground?.version !== 1)
      note(at("initialize"), false, "no playground capability of version 1");
    else if (!isDeepStrictEqual(playground.outputs, manifest.outputs))
      note(
        at("initialize"),
        false,
        "the playground capability's outputs differ from the manifest's",
      );
    else note(at("initialize"), true);
    client.notify("initialized", {});

    let version = 0;
    const open = (name: string, text: string) => {
      const uri = `playground:///conformance/${name}${manifest.extensions[0] ?? ""}`;
      client.notify("textDocument/didOpen", {
        textDocument: { uri, languageId: manifest.id, version: ++version, text },
      });
      return uri;
    };
    const diagnosticsOf = (uri: string) =>
      new Promise<unknown[]>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Timeout("no diagnostics published")), patience);
        const off = client.onNotification("textDocument/publishDiagnostics", (p) => {
          const params = p as { uri?: string; diagnostics?: unknown[] };
          if (params.uri !== uri) return;
          clearTimeout(timer);
          off();
          resolve(params.diagnostics ?? []);
        });
      });

    // 4. Editor features.
    if (options.diagnostic) {
      const waiting = diagnosticsOf(
        `playground:///conformance/diagnostic${manifest.extensions[0] ?? ""}`,
      );
      open("diagnostic", options.diagnostic.text);
      await waiting.then(
        (d) =>
          note(
            at("diagnostics"),
            d.length > 0,
            d.length > 0 ? undefined : "none for an erroneous document",
          ),
        (e: unknown) => note(at("diagnostics"), false, String(e)),
      );
    }
    if (options.hover) {
      const uri = open("hover", options.hover.text);
      const { line, character, contains } = options.hover;
      await client
        .request<{ contents?: unknown } | null>(
          "textDocument/hover",
          { textDocument: { uri }, position: { line, character } },
          { timeoutMs: patience },
        )
        .result.then(
          (h) => {
            const shown = JSON.stringify(h?.contents ?? "");
            note(
              at("hover"),
              shown.includes(contains),
              shown.includes(contains) ? undefined : `got ${shown}`,
            );
          },
          (e: unknown) => note(at("hover"), false, String(e)),
        );
    } else if (init.capabilities?.hoverProvider && manifest.examples[0]) {
      const uri = open("hover-any", await readFile(join(dir, manifest.examples[0].path), "utf8"));
      await client
        .request(
          "textDocument/hover",
          { textDocument: { uri }, position: { line: 0, character: 0 } },
          { timeoutMs: patience },
        )
        .result.then(
          () => note(at("hover"), true),
          (e: unknown) => note(at("hover"), false, String(e)),
        );
    }
    if (options.completion) {
      const uri = open("completion", options.completion.text);
      const { line, character, label: wanted } = options.completion;
      await client
        .request<unknown>(
          "textDocument/completion",
          { textDocument: { uri }, position: { line, character } },
          { timeoutMs: patience },
        )
        .result.then(
          (c) => {
            const items = (
              Array.isArray(c) ? c : ((c as { items?: unknown[] } | null)?.items ?? [])
            ) as { label?: string }[];
            const found = items.some((i) => i.label === wanted);
            note(
              at("completion"),
              found,
              found ? undefined : `${wanted} not among ${items.length} items`,
            );
          },
          (e: unknown) => note(at("completion"), false, String(e)),
        );
    }

    // 5. Outputs on every example.
    const streamed = new Map<string | number, Item[]>();
    client.onNotification(METHODS.progress, (p) => {
      const { request, step } = (p ?? {}) as { request?: unknown; step?: unknown };
      if ((typeof request !== "number" && typeof request !== "string") || typeof step !== "string")
        malformed.push(`${METHODS.progress}: expected { request, step }`);
    });
    client.onNotification(METHODS.items, (p) => {
      const params = streamedItems(p);
      if (!params) {
        malformed.push(`${METHODS.items}: expected { request, items }`);
        return;
      }
      const list = streamed.get(params.request) ?? [];
      for (const raw of params.items) {
        const item = checkItem(raw);
        if (typeof item === "string") malformed.push(`an item: ${item}`);
        else list.push(item);
      }
      streamed.set(params.request, list);
    });
    const produce = async (output: OutputDecl, uri: string, trigger: Trigger, text: string) => {
      const lines = text.split("\n");
      const range = {
        start: { line: 0, character: 0 },
        end: { line: lines.length - 1, character: (lines.at(-1) ?? "").length },
      };
      const pending = client.request<ProduceResult>(
        METHODS.produce,
        { output: output.id, textDocument: { uri }, trigger, ...(output.needs ? { range } : {}) },
        { timeoutMs: patience },
      );
      const result = await pending.result;
      const items = [...(streamed.get(pending.id) ?? [])];
      for (const raw of result.items ?? []) {
        const item = checkItem(raw);
        if (typeof item === "string") throw new Error(`an item: ${item}`);
        items.push(item);
      }
      for (const item of items)
        if (item.op !== "clear" && !output.kinds.includes(item.kind))
          throw new Error(`an item of kind ${item.kind}, which ${output.id} does not declare`);
      return { result, items };
    };
    for (const example of manifest.examples) {
      const text = await readFile(join(dir, example.path), "utf8");
      const uri = open(`example-${example.name.replace(/[^A-Za-z0-9-]/g, "-")}`, text);
      // What Run shows: the text of every output that runs on Run, in order (D56).
      let printed = "";
      const statuses: string[] = [];
      let ran = true;
      for (const output of manifest.outputs) {
        const trigger = output.triggers[0] ?? "run";
        const check = at(`${output.id} on ${example.name}`);
        try {
          const { result, items } = await produce(output, uri, trigger, text);
          if (output.triggers.includes("run")) {
            printed += printedText(items);
            statuses.push(`${output.id}: ${result.status}`);
            if (result.status !== (example.status ?? "ok")) ran = false;
          }
          note(check, true);
        } catch (error) {
          note(check, false, String(error));
          ran = false;
        }
      }
      if (example.expected) {
        const expected = await readFile(join(dir, example.expected), "utf8");
        const status = example.status ?? "ok";
        note(
          at(`Run on ${example.name}`),
          printed === expected && ran,
          printed === expected
            ? ran
              ? undefined
              : `statuses ${statuses.join(", ")}, expected ${status}`
            : `printed ${JSON.stringify(printed)}, expected ${JSON.stringify(expected)}`,
        );
      }
    }

    // 5b. A `change` output on a document it cannot be produced from.
    if (options.invalid) {
      const uri = open("invalid", options.invalid.text);
      for (const output of manifest.outputs.filter((o) => o.triggers.includes("change"))) {
        const check = at(`${output.id} on an invalid document`);
        try {
          const { result, items } = await produce(output, uri, "change", options.invalid.text);
          const failed = result.status === "error" && items.length > 0;
          note(
            check,
            failed,
            failed
              ? undefined
              : `answered ${result.status} with ${items.length} items, expected error with its reason`,
          );
        } catch (error) {
          note(check, false, String(error));
        }
      }
    }

    // 6. Cancellation.
    const first = manifest.examples[0];
    const output = manifest.outputs.find((o) => o.triggers.includes("run")) ?? manifest.outputs[0];
    if (first && output) {
      const uri = open("cancel", await readFile(join(dir, first.path), "utf8"));
      const pending = client.request(
        METHODS.produce,
        { output: output.id, textDocument: { uri }, trigger: output.triggers[0] ?? "run" },
        { timeoutMs: 250 + (output.timeoutMs ?? 5000) },
      );
      pending.cancel();
      await pending.result.then(
        () => note(at("cancel"), true),
        (error: unknown) => {
          if (error instanceof RpcError && error.code === ErrorCodes.RequestCancelled)
            note(at("cancel"), true);
          else if (error instanceof Timeout)
            note(
              at("cancel"),
              true,
              "no answer after a cancel: the host will restart this worker on a timeout",
            );
          else note(at("cancel"), false, String(error));
        },
      );
    }

    await client.request("shutdown", undefined, { timeoutMs: patience }).result.catch(() => {});

    // 7. Containment, and what was said wrong.
    const refused = started.flatMap((s) => s.node.refused);
    note(
      at("no requests"),
      refused.length === 0,
      refused.length === 0 ? undefined : `tried ${refused.join(", ")}`,
    );
    const dropped = started.reduce((n, s) => n + s.node.dropped, 0);
    note(
      at("messages"),
      malformed.length === 0 && dropped === 0,
      malformed.length + dropped === 0
        ? undefined
        : [...malformed, ...(dropped ? [`${dropped} non-string messages`] : [])].join("; "),
    );
    client.close();
    router.close();
  } finally {
    await Promise.all(started.map((s) => s.node.terminate()));
  }
}
