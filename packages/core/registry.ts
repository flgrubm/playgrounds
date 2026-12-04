/**
 * What a page shares between its playgrounds (docs/plan.md D5, D12, D69), in
 * two parts:
 *
 * - the **catalog**, per base: the index, each package's manifest and
 *   grammar, renderers and the frame documents. A name (an id or an alias) is
 *   resolved to an id once. Highlighting and drawing items need only this and
 *   never build an `Engine`.
 * - the **engines**, per base, scope and id: one engine and one
 *   language-server client per package, made when first asked for. So a
 *   package and its alias share one engine.
 *
 * One engine runs the code of every playground of its package in its
 * registry, and its workers keep what that code leaves in them: playgrounds
 * whose authors do not trust each other must not share one. A registry is per
 * base and scope (D63); a playground holds its package while it lives, and an
 * engine nobody holds is stopped and dropped after a grace period.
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
  PlaygroundError,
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

/** A package as the catalog knows it: everything but the engine, which is made when first read. */
export interface Language {
  manifest: Manifest;
  /** The package's directory. */
  base: URL;
  highlighter: Highlighter;
  /** The grammar's name, for the highlighter. */
  grammar: string;
  /** The package's engine, made on first read (this registry's scope). */
  readonly engine: Engine;
  /** The language-server client, once the engine is active; a new one after the engine stopped. */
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

/** Why a request for a file failed, as a `PlaygroundError`. */
function httpError(url: URL, status: number): PlaygroundError {
  return new PlaygroundError("network", `${url.pathname}: HTTP ${status}`, { url: url.href });
}

export class Registry {
  readonly #baseInput: string | URL;
  #base: URL | undefined;
  #index: Promise<Index> | undefined;
  /** Catalog entries by package id. */
  readonly #languages = new Map<string, Promise<Language>>();
  /** A name as given (an id or an alias) to the id it means, once found. */
  readonly #ids = new Map<string, string>();
  readonly #renderers = new Map<string, Promise<Blob>>();
  /** Holders per package id, and the timer that drops an engine nobody holds. */
  readonly #held = new Map<string, number>();
  readonly #dropping = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #releaseAfterMs: number;

  constructor(base: string | URL, options: RegistryOptions = {}) {
    this.#baseInput = base;
    this.#releaseAfterMs = options.releaseAfterMs ?? 30_000;
  }

  /** The id a name (an id or an alias) means, if the index has it. */
  async resolve(name: string): Promise<string | undefined> {
    const known = this.#ids.get(name);
    if (known !== undefined) return known;
    return (await this.find(name))?.id;
  }

  /** How many playgrounds hold a package now (by id; an alias counts as its id once resolved). */
  holders(name: string): number {
    return this.#held.get(this.#ids.get(name) ?? name) ?? 0;
  }

  /**
   * Holds a package, by its id, while a playground lives; the function
   * returned lets go. When the last holder lets go, the package's engine is
   * stopped (its frame and workers end) and dropped, after the grace period
   * (D63).
   */
  hold(id: string): () => void {
    clearTimeout(this.#dropping.get(id));
    this.#dropping.delete(id);
    this.#held.set(id, (this.#held.get(id) ?? 0) + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = (this.#held.get(id) ?? 1) - 1;
      if (left > 0) {
        this.#held.set(id, left);
        return;
      }
      this.#held.delete(id);
      this.#dropping.set(
        id,
        setTimeout(() => {
          this.#dropping.delete(id);
          const language = this.#languages.get(id);
          this.#languages.delete(id);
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
    if (!response.ok) throw httpError(url, response.status);
    const bytes = await response.arrayBuffer();
    await checkHash(bytes, manifest.grammar.hash, manifest.grammar.path);
    return JSON.parse(new TextDecoder().decode(bytes)) as Grammar;
  }

  async #json(url: URL): Promise<unknown> {
    const response = await fetch(url).catch((cause: unknown) => {
      throw new PlaygroundError(
        "network",
        `${url.pathname}: ${cause instanceof Error ? cause.message : String(cause)}`,
        { url: url.href },
        { cause },
      );
    });
    if (!response.ok) throw httpError(url, response.status);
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
        if (!r.ok) throw httpError(new URL(url), r.status);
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
    const entry = index.find((p) => p.id === name || p.aliases.includes(name));
    if (entry) this.#ids.set(name, entry.id);
    return entry;
  }

  /**
   * A package's catalog entry, loaded once per page under its id: manifest
   * and grammar now; the engine only when something reads `engine`.
   */
  async language(name: string): Promise<Language> {
    const id = await this.resolve(name);
    if (id === undefined)
      throw new PlaygroundError("package-not-found", `no playground package for "${name}"`, {
        url: new URL("index.json", this.base).href,
      });
    let language = this.#languages.get(id);
    if (!language) {
      language = this.#load(id);
      this.#languages.set(id, language);
      language.catch(() => this.#languages.delete(id));
    }
    return language;
  }

  async #load(id: string): Promise<Language> {
    const entry = (await this.index()).find((p) => p.id === id) as IndexEntry;
    const base = new URL(entry.path.endsWith("/") ? entry.path : `${entry.path}/`, this.base);
    const manifestUrl = new URL("manifest.json", base);
    const result = validate(manifestSchema, await this.#json(manifestUrl));
    if (!result.ok)
      throw new PlaygroundError("package-invalid", `${entry.id}: ${formatIssues(result.issues)}`, {
        url: manifestUrl.href,
      });
    const manifest = result.value;
    const grammar = await this.#grammar(manifest, base);
    const { frames, blobs } = await this.#indexOf();
    let engine: Engine | undefined;
    let client: Promise<LSPClient> | undefined;
    const made = (): Engine => {
      if (!engine) {
        const e = new Engine({
          manifest,
          base,
          ...(blobs === undefined ? {} : { blobs: new URL(blobs, this.base) }),
          launch: (policy) => openFrame(new URL(frames[policy], this.base).href),
        });
        // A stopped engine's client goes with its connection: the next activation makes a new one.
        e.onState((state) => {
          if (state.kind === "idle") client = undefined;
        });
        engine = e;
      }
      return engine;
    };
    return {
      manifest,
      base,
      highlighter: new Highlighter([grammar]),
      grammar: grammar.name,
      get engine(): Engine {
        return made();
      },
      client: () => {
        client ??= made()
          .activate()
          .then(async () => {
            // Loaded on activation: the client and its Markdown renderer are
            // not needed before (O11).
            const { languageClient } = await import("./lsp.ts");
            const c = languageClient(made());
            await c.initializing;
            return c;
          });
        return client;
      },
    };
  }
}

/**
 * Where playgrounds are served when nothing says (D69): beside the element's
 * module in a built directory (the build defines `__PLAYGROUNDS_BUILT__`), else
 * `/playgrounds/`; `configure({ base })` sets it for a page.
 */
declare const __PLAYGROUNDS_BUILT__: boolean | undefined;
let configured: string | undefined;

/** Sets what a page needs once: the default base of its playgrounds. */
export function configure(options: { base?: string | URL }): void {
  if (options.base !== undefined) configured = String(options.base);
}

/** The default base: configured, else beside the built element, else `/playgrounds/`. */
export function defaultBase(): string {
  if (configured !== undefined) return configured;
  if (typeof __PLAYGROUNDS_BUILT__ !== "undefined" && __PLAYGROUNDS_BUILT__)
    return new URL("../", import.meta.url).href;
  return "/playgrounds/";
}

const registries = new Map<string, Registry>();

/**
 * The page's registry for `base` (default: `defaultBase()`) and `scope`
 * (default none): one per pair, shared. Playgrounds share an engine only
 * within a scope (D63).
 */
export function registry(base: string | URL = defaultBase(), scope = ""): Registry {
  const key = `${String(base)}\u0000${scope}`;
  let r = registries.get(key);
  if (!r) {
    r = new Registry(base);
    registries.set(key, r);
  }
  return r;
}
