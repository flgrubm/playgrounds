/**
 * The model's observable snapshot (docs/plan.md D79): a store that keeps one
 * immutable object until something changes, shares the parts that did not
 * change, and tells its listeners once per microtask.
 *
 * - `get()` returns the same object (`Object.is`) until `commit()` brings a
 *   different value; a commit equal to the current one changes nothing.
 * - `subscribe` is one stable function; a listener is called with no argument,
 *   after a change, at most once per microtask (`touch()` notifies without a
 *   commit, for a change the snapshot does not carry).
 * - `select()` reads one part, identical while that part does not change.
 *
 * No DOM, no framework: `useSyncExternalStore`, a Vue ref, a Svelte store or a
 * Solid signal wrap `subscribe` and `get`.
 */

/** A part of a snapshot, kept identical while it does not change. */
export interface Selection<T> {
  get(): T;
  subscribe(listener: () => void): () => void;
}

export interface Store<S extends { readonly version: number }> {
  /** The current snapshot. */
  get(): S;
  /** Makes `next` current if it differs; returns whether it did. `version` counts the changes. */
  commit(next: Omit<S, "version">): boolean;
  /** Notifies without a commit. */
  touch(): void;
  readonly subscribe: (listener: () => void) => () => void;
  select<T>(pick: (snapshot: S) => T): Selection<T>;
  /** Drops every listener: nothing is notified afterwards. */
  dispose(): void;
}

function plain(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * `next`, with every part equal to the same part of `prev` replaced by it, so
 * an unchanged part keeps its identity. Arrays and plain objects are compared
 * by content; anything else (a class instance, a function) by identity.
 */
export function share<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return prev as T;
  if (typeof next !== "object" || next === null || typeof prev !== "object" || prev === null)
    return next;
  if (Array.isArray(next)) {
    if (!Array.isArray(prev)) return next;
    const out = (next as unknown[]).map((v, i) => share(prev[i], v));
    return (out.length === prev.length && out.every((v, i) => v === prev[i]) ? prev : out) as T;
  }
  if (Array.isArray(prev) || !plain(next) || !plain(prev)) return next;
  const p = prev as Record<string, unknown>;
  const n = next as Record<string, unknown>;
  const keys = Object.keys(n);
  const out: Record<string, unknown> = {};
  let same = keys.length === Object.keys(p).length;
  for (const key of keys) {
    out[key] = share(p[key], n[key]);
    if (!(key in p) || out[key] !== p[key]) same = false;
  }
  return (same ? prev : out) as T;
}

export function createStore<S extends { readonly version: number }>(
  initial: Omit<S, "version">,
): Store<S> {
  const listeners = new Set<() => void>();
  let current = { ...initial, version: 0 } as S;
  let queued = false;
  let disposed = false;

  const schedule = (): void => {
    if (queued || disposed) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (disposed) return;
      for (const listener of [...listeners]) listener();
    });
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    get: () => current,
    commit(next) {
      const { version: _, ...before } = current;
      const shared = share(before, next);
      if (shared === before) return false;
      current = { ...(shared as object), version: current.version + 1 } as S;
      schedule();
      return true;
    },
    touch: schedule,
    subscribe,
    select<T>(pick: (snapshot: S) => T): Selection<T> {
      let from = current;
      let value = pick(from);
      const get = (): T => {
        if (from !== current) {
          from = current;
          value = share(value, pick(from));
        }
        return value;
      };
      return {
        get,
        subscribe(listener) {
          let seen = get();
          return subscribe(() => {
            const now = get();
            if (Object.is(now, seen)) return;
            seen = now;
            listener();
          });
        },
      };
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
