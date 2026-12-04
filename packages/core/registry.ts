/**
 * What a page shares between its playgrounds (docs/plan.md D5, D12): per
 * language one manifest, one highlighter, one engine and one language-server
 * client, made on first use. Nothing large loads until `activate`.
 *
 * One engine runs the code of every playground of its language in its
 * registry, and its workers keep what that code leaves in them: playgrounds
 * whose authors do not trust each other must not share one. A registry is
 * per base and scope (D63); a playground holds its language while it lives,
 * and an engine nobody holds is stopped and dropped after a grace period.
 *
 * Layout under `base` (what the flake's `packages.playgrounds` builds):
 *
 *   index.json                  version 2 (packages/build/site.ts, D68): the packages,
 *                               the frame documents' paths, the blobs' directory
 *   frame/<policy>/<hash>.html  the frame documents
 *   blobs/<sha256>.<ext>        each package's worker files
 *   <path>/manifest.json        each package, at the path the index names
 */
import type { LSPClient } from "@codemirror/lsp-client";
import {
  formatIssues,
  type Manifest,
  manifestSchema,
  type Policy,
  validate,
} from "../protocol/index.ts";
import { Engine } from "./engine.ts";
import { checkHash } from "./hash.ts";
import { type Grammar, Highlighter } from "./highlight.ts";
import { openFrame } from "./sandbox.ts";

export interface IndexEntry {
  id: string;
  aliases: string[];
  /** The package's directory, relative to `base`. */
  path: string;
}

export interface Language {
  manifest: Manifest;
  /** The package's directory. */
  base: URL;
  highlighter: Highlighter;
  /** The grammar's name, for the highlighter. */
  grammar: string;
  engine: Engine;
  /** The language-server client, once the engine is active. */
  client(): Promise<LSPClient>;
}

/** The frame documents' paths, relative to `index.json`. */
type Frames = Record<Policy | "render", string>;

interface Index {
  packages: IndexEntry[];
  frames: Frames;
  /** The stored files' directory, relative to `index.json`. */
  blobs?: string;
}

export interface RegistryOptions {
  /** How long an engine nobody holds lives on, in ms (default 30 s): a redraw that re-attaches keeps it. */
  releaseAfterMs?: number;
}

export class Registry {
  readonly #baseInput: string | URL;
  #base: URL | undefined;
  #index: Promise<Index> | undefined;
  readonly #languages = new Map<string, Promise<Language>>();
  readonly #renderers = new Map<string, Promise<Blob>>();
  /** Holders per language name, and the timer that drops a language nobody holds. */
  readonly #held = new Map<string, number>();
  readonly #dropping = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #releaseAfterMs: number;

  constructor(base: string | URL, options: RegistryOptions = {}) {
    this.#baseInput = base;
    this.#releaseAfterMs = options.releaseAfterMs ?? 30_000;
  }

  /** How many playgrounds hold a language now. */
  holders(name: string): number {
    return this.#held.get(name) ?? 0;
  }

  /**
   * Holds a language while a playground lives; the function returned lets go.
   * When the last holder lets go, the language's engine is stopped (its frame
   * and workers end) and the language dropped, after the grace period (D63).
   */
  hold(name: string): () => void {
    clearTimeout(this.#dropping.get(name));
    this.#dropping.delete(name);
    this.#held.set(name, (this.#held.get(name) ?? 0) + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = (this.#held.get(name) ?? 1) - 1;
      if (left > 0) {
        this.#held.set(name, left);
        return;
      }
      this.#held.delete(name);
      this.#dropping.set(
        name,
        setTimeout(() => {
          this.#dropping.delete(name);
          const language = this.#languages.get(name);
          this.#languages.delete(name);
          void language?.then((l) => l.engine.close()).catch(() => {});
        }, this.#releaseAfterMs),
      );
    };
  }

  /** Where the playgrounds are, resolved against the page on first use (none on a server). */
  get base(): URL {
    this.#base ??= new URL(this.#baseInput, globalThis.location?.href);
    return this.#base;
  }

  /** The package's grammar, checked against the manifest's hash (D51). */
  async #grammar(manifest: Manifest, base: URL): Promise<Grammar> {
    const url = new URL(manifest.grammar.path, base);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url.pathname}: HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    await checkHash(bytes, manifest.grammar.hash, manifest.grammar.path);
    return JSON.parse(new TextDecoder().decode(bytes)) as Grammar;
  }

  async #json(url: URL): Promise<unknown> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url.pathname}: HTTP ${response.status}`);
    return response.json();
  }

  /** `index.json`, fetched once; a failed fetch is tried again at the next use. */
  #indexOf(): Promise<Index> {
    this.#index ??= (this.#json(new URL("index.json", this.base)) as Promise<Index>).catch(
      (error: unknown) => {
        this.#index = undefined;
        throw error;
      },
    );
    return this.#index;
  }

  /** The renderer frame document's URL (D13). */
  async rendererFrame(): Promise<string> {
    return new URL((await this.#indexOf()).frames.render, this.base).href;
  }

  /**
   * The renderer module for an item kind, from a language's package (its
   * manifest's `renderers`), or undefined if it declares none.
   */
  async renderer(language: Language, kind: string): Promise<Blob | undefined> {
    const entry = language.manifest.renderers?.find((r) => r.kind === kind);
    if (!entry) return undefined;
    const url = new URL(entry.module, language.base).href;
    let module = this.#renderers.get(url);
    if (!module) {
      module = fetch(url).then(async (r) => {
        if (!r.ok) throw new Error(`${entry.module}: HTTP ${r.status}`);
        const bytes = await r.arrayBuffer();
        await checkHash(bytes, entry.hash, entry.module);
        return new Blob([bytes], { type: "text/javascript" });
      });
      this.#renderers.set(url, module);
      module.catch(() => this.#renderers.delete(url));
    }
    return module;
  }

  /** The packages this base offers. */
  async index(): Promise<IndexEntry[]> {
    return (await this.#indexOf()).packages;
  }

  /** The package for an id or alias (a code fence's label), or undefined. */
  async find(name: string): Promise<IndexEntry | undefined> {
    const index = await this.index();
    return index.find((p) => p.id === name || p.aliases.includes(name));
  }

  /** A language, loaded once per page: manifest and grammar now, the engine on activation. */
  language(name: string): Promise<Language> {
    let language = this.#languages.get(name);
    if (!language) {
      language = this.#load(name);
      this.#languages.set(name, language);
      language.catch(() => this.#languages.delete(name));
    }
    return language;
  }

  async #load(name: string): Promise<Language> {
    const entry = await this.find(name);
    if (!entry) throw new Error(`no playground package for "${name}"`);
    const base = new URL(entry.path.endsWith("/") ? entry.path : `${entry.path}/`, this.base);
    const result = validate(manifestSchema, await this.#json(new URL("manifest.json", base)));
    if (!result.ok) throw new Error(`${entry.id}: ${formatIssues(result.issues)}`);
    const manifest = result.value;
    const grammar = await this.#grammar(manifest, base);
    const { frames, blobs } = await this.#indexOf();
    const engine = new Engine({
      manifest,
      base,
      ...(blobs === undefined ? {} : { blobs: new URL(blobs, this.base) }),
      launch: (policy) => openFrame(new URL(frames[policy], this.base).href),
    });
    let client: Promise<LSPClient> | undefined;
    return {
      manifest,
      base,
      highlighter: new Highlighter([grammar]),
      grammar: grammar.name,
      engine,
      client: () => {
        client ??= engine.activate().then(async () => {
          // Loaded on activation: the client and its Markdown renderer are
          // not needed before (O11).
          const { languageClient } = await import("./lsp.ts");
          const c = languageClient(engine);
          await c.initializing;
          return c;
        });
        return client;
      },
    };
  }
}

const registries = new Map<string, Registry>();

/**
 * The page's registry for `base` (default `/playgrounds/`) and `scope`
 * (default none): one per pair, shared. Playgrounds share an engine only
 * within a scope (D63).
 */
export function registry(base: string | URL = "/playgrounds/", scope = ""): Registry {
  const key = `${String(base)}\u0000${scope}`;
  let r = registries.get(key);
  if (!r) {
    r = new Registry(base);
    registries.set(key, r);
  }
  return r;
}
