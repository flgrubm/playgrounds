/**
 * Storing and sharing programs (docs/plan.md D16). The interface is open: a
 * site may pass any object that implements it, so programs can live on the
 * site's own backend, with its own accounts and permissions; keys and `meta`
 * are the backend's. Three adapters come with the core:
 *
 *   noStorage()            nothing is kept
 *   browserStorage()       IndexedDB on the page's origin (never the frame's)
 *   httpStorage(url)       a small JSON API any backend can implement
 *
 * A program loaded from a link or from another user is untrusted input: it
 * fills the editor and runs only when the reader presses Run (D5).
 */

export interface Program {
  /** A package id. */
  language: string;
  files: { name: string; text: string }[];
  /** The backend's own: title, author, visibility…; passed through untouched. */
  meta?: Record<string, unknown>;
}

export interface Entry {
  key: string;
  /** ISO 8601. */
  updated: string;
  /** For optimistic concurrency: the version last read (an ETag). */
  version?: string;
  meta?: Record<string, unknown>;
}

export interface Storage {
  list(query?: {
    prefix?: string;
    cursor?: string;
  }): Promise<{ entries: Entry[]; cursor?: string }>;
  load(key: string): Promise<(Program & { version?: string }) | undefined>;
  /** Saves under `key`, or under a new key the backend chooses when `key` is undefined. */
  save(key: string | undefined, program: Program, expected?: string): Promise<Entry>;
  delete(key: string): Promise<void>;
  /** A link another reader can open, if the backend shares. */
  share?(key: string): Promise<URL>;
}

/** Saving failed because someone saved a newer version first. */
export class Conflict extends Error {}

export function noStorage(): Storage {
  return {
    list: async () => ({ entries: [] }),
    load: async () => undefined,
    save: async (key) => ({ key: key ?? crypto.randomUUID(), updated: new Date().toISOString() }),
    delete: async () => {},
  };
}

/** IndexedDB on the page's origin: per reader, per browser. */
export function browserStorage(name = "playgrounds"): Storage {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("programs");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const run = async <T>(
    mode: IDBTransactionMode,
    f: (s: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = f(db.transaction("programs", mode).objectStore("programs"));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  };
  type Stored = Program & { updated: string; version: string };
  return {
    list: async (query) => {
      const all = await run(
        "readonly",
        (s) => s.getAll() as IDBRequest<(Stored & { key: string })[]>,
      );
      return {
        entries: all
          .filter((p) => !query?.prefix || p.key.startsWith(query.prefix))
          .map((p) => ({
            key: p.key,
            updated: p.updated,
            version: p.version,
            ...(p.meta ? { meta: p.meta } : {}),
          })),
      };
    },
    load: async (key) => {
      const p = await run("readonly", (s) => s.get(key) as IDBRequest<Stored | undefined>);
      return (
        p && {
          language: p.language,
          files: p.files,
          version: p.version,
          ...(p.meta ? { meta: p.meta } : {}),
        }
      );
    },
    save: async (key, program, expected) => {
      const k = key ?? crypto.randomUUID();
      const stored = {
        ...program,
        key: k,
        updated: new Date().toISOString(),
        version: crypto.randomUUID(),
      };
      // Check and write in one transaction: another tab cannot save in between.
      const db = await open();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction("programs", "readwrite");
          const store = tx.objectStore("programs");
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error ?? new Error("the save was aborted"));
          if (expected === undefined) {
            store.put(stored, k);
            return;
          }
          const current = store.get(k) as IDBRequest<Stored | undefined>;
          current.onsuccess = () => {
            if (current.result && current.result.version !== expected) {
              reject(new Conflict(`${k} changed since it was loaded`));
              tx.abort();
            } else store.put(stored, k);
          };
        });
      } finally {
        db.close();
      }
      return { key: k, updated: stored.updated, version: stored.version };
    },
    delete: async (key) => {
      await run("readwrite", (s) => s.delete(key));
    },
  };
}

/**
 * A backend over HTTP, any that implements:
 *
 *   GET    {base}programs?prefix=&cursor=   → { entries: Entry[], cursor? }
 *   GET    {base}programs/{key}             → Program, with an ETag
 *   POST   {base}programs                   → Entry   (a new key)
 *   PUT    {base}programs/{key}             → Entry   (If-Match: the version; 412 on a conflict)
 *   DELETE {base}programs/{key}             → 204
 *   POST   {base}programs/{key}/share       → { url }
 *
 * Authentication is the backend's: same-origin cookies, or the headers
 * `headers()` gives each request.
 */
export function httpStorage(
  base: string | URL,
  options: { headers?: () => Record<string, string>; fetch?: typeof fetch } = {},
): Storage {
  const root = new URL("programs", new URL(base, globalThis.location?.href));
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const call = async (url: URL, init: RequestInit = {}) => {
    const response = await doFetch(url, {
      credentials: "same-origin",
      ...init,
      headers: {
        Accept: "application/json",
        ...options.headers?.(),
        ...(init.headers as Record<string, string>),
      },
    });
    if (response.status === 412) throw new Conflict(`${url.pathname} changed since it was loaded`);
    if (!response.ok && response.status !== 404)
      throw new Error(`${init.method ?? "GET"} ${url.pathname}: HTTP ${response.status}`);
    return response;
  };
  const keyUrl = (key: string) => new URL(`programs/${encodeURIComponent(key)}`, root);
  const json = { "Content-Type": "application/json" };
  return {
    list: async (query) => {
      const url = new URL(root);
      if (query?.prefix) url.searchParams.set("prefix", query.prefix);
      if (query?.cursor) url.searchParams.set("cursor", query.cursor);
      return (await (await call(url)).json()) as { entries: Entry[]; cursor?: string };
    },
    load: async (key) => {
      const response = await call(keyUrl(key));
      if (response.status === 404) return undefined;
      const version = response.headers.get("ETag") ?? undefined;
      return { ...((await response.json()) as Program), ...(version ? { version } : {}) };
    },
    save: async (key, program, expected) => {
      const response = await call(key === undefined ? root : keyUrl(key), {
        method: key === undefined ? "POST" : "PUT",
        headers: { ...json, ...(expected !== undefined ? { "If-Match": expected } : {}) },
        body: JSON.stringify(program),
      });
      return (await response.json()) as Entry;
    },
    delete: async (key) => {
      await call(keyUrl(key), { method: "DELETE" });
    },
    share: async (key) => {
      const response = await call(new URL(`programs/${encodeURIComponent(key)}/share`, root), {
        method: "POST",
      });
      return new URL(((await response.json()) as { url: string }).url);
    },
  };
}

const toBase64Url = (bytes: Uint8Array<ArrayBuffer>) => {
  // In slices: spreading a large array into one call overflows the stack.
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};
const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** The most a share link may unpack to. */
const MAX_UNPACKED = 1_000_000;

/** All of `stream`, or undefined as soon as it passes `limit` bytes (a link can be a decompression bomb). */
async function readUpTo(
  stream: ReadableStream<Uint8Array>,
  limit: number,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

/** A program as a URL fragment value (deflate-raw, base64url); the fragment never reaches a server. */
export async function encodeProgram(program: Program): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(program));
  const packed = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return toBase64Url((await readUpTo(packed, Number.POSITIVE_INFINITY)) as Uint8Array<ArrayBuffer>);
}

/** The program in a fragment value, or undefined if it is not one; at most 1 MB unpacked. */
export async function decodeProgram(value: string): Promise<Program | undefined> {
  try {
    const unpacked = new Blob([fromBase64Url(value)])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    const bytes = await readUpTo(unpacked, MAX_UNPACKED);
    if (!bytes) return undefined;
    const data = JSON.parse(new TextDecoder().decode(bytes)) as Program;
    const valid =
      typeof data.language === "string" &&
      Array.isArray(data.files) &&
      data.files.every((f) => typeof f?.name === "string" && typeof f?.text === "string");
    return valid
      ? { language: data.language, files: data.files.map(({ name, text }) => ({ name, text })) }
      : undefined;
  } catch {
    return undefined;
  }
}
