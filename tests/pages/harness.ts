/**
 * The e2e harness page's script: loads packages through the real core
 * (openFrame, Engine) and exposes a small API on `window.harness` for
 * Playwright to drive. It is the page's only script, served as a file, so
 * the page's strict CSP holds.
 */
import { Engine } from "../../packages/core/engine.ts";
import { Client } from "../../packages/core/rpc.ts";
import { openFrame } from "../../packages/core/sandbox.ts";
import {
  formatIssues,
  type Item,
  manifestSchema,
  validate,
} from "../../packages/protocol/index.ts";

type Frames = Record<"wasm" | "eval", { path: string }>;

const engines = new Map<string, { engine: Engine; client: Client }>();
let frames: Frames | undefined;

async function load(id: string) {
  frames ??= (await (await fetch("/frames.json")).json()) as Frames;
  const base = new URL(`/packages/${id}/`, location.href);
  const raw: unknown = await (await fetch(new URL("manifest.json", base))).json();
  const result = validate(manifestSchema, raw);
  if (!result.ok) throw new Error(formatIssues(result.issues));
  const known = frames;
  const engine = new Engine({
    manifest: result.value,
    base,
    launch: (policy) => openFrame(new URL(known[policy].path, location.href).href),
  });
  const client = new Client(engine.channel);
  engines.set(id, { engine, client });
  return engine.download;
}

function get(id: string) {
  const found = engines.get(id);
  if (!found) throw new Error(`${id} is not loaded`);
  return found;
}

const harness = {
  load,
  async activate(id: string) {
    const { engine, client } = get(id);
    await engine.activate();
    await client.request("initialize", {
      processId: null,
      rootUri: null,
      capabilities: { experimental: { playground: { version: 1, kinds: [] } } },
      initializationOptions: { site: location.origin },
    }).result;
    client.notify("initialized", {});
    return engine.state;
  },
  open(id: string, uri: string, text: string) {
    get(id).client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: id, version: 1, text },
    });
  },
  async run(id: string, uri: string, output = "run") {
    const streamed: Item[] = [];
    const result = await get(id).engine.produce(
      { output, textDocument: { uri }, trigger: "run" },
      (items) => streamed.push(...items),
    );
    return { streamed, result };
  },
  state: (id: string) => get(id).engine.state,
  frames: () => document.querySelectorAll("iframe").length,
};

declare global {
  interface Window {
    harness: typeof harness;
  }
}
window.harness = harness;
document.documentElement.dataset["ready"] = "true";
