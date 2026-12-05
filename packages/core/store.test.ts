import { describe, expect, it } from "vitest";
import { createStore, share } from "./store.ts";

interface S {
  version: number;
  a: { n: number }[];
  b: string;
}

const make = () => createStore<S>({ a: [{ n: 1 }, { n: 2 }], b: "x" });
const tick = () => new Promise<void>((r) => queueMicrotask(r));

describe("share", () => {
  it("keeps the identity of what is equal, and of the array when every element is", () => {
    const prev = { list: [{ n: 1 }, { n: 2 }], s: "x" };
    const next = share(prev, { list: [{ n: 1 }, { n: 3 }], s: "x" });
    expect(next).not.toBe(prev);
    expect(next.list[0]).toBe(prev.list[0]);
    expect(next.list[1]).not.toBe(prev.list[1]);
    expect(share(prev, { list: [{ n: 1 }, { n: 2 }], s: "x" })).toBe(prev);
  });

  it("compares class instances by identity", () => {
    const e = new Error("x");
    expect(share({ e }, { e: new Error("x") }).e).not.toBe(e);
    expect(share({ e }, { e }).e).toBe(e);
  });
});

describe("the store", () => {
  it("returns the same snapshot until a commit differs", () => {
    const store = make();
    const first = store.get();
    expect(store.get()).toBe(first);
    expect(store.commit({ a: [{ n: 1 }, { n: 2 }], b: "x" })).toBe(false);
    expect(store.get()).toBe(first);
    expect(store.commit({ a: [{ n: 1 }, { n: 2 }], b: "y" })).toBe(true);
    const second = store.get();
    expect(second).not.toBe(first);
    expect(second.version).toBe(first.version + 1);
    expect(second.a).toBe(first.a);
  });

  it("notifies once per microtask, with no argument", async () => {
    const store = make();
    const calls: unknown[][] = [];
    store.subscribe((...args: unknown[]) => calls.push(args));
    store.commit({ a: [], b: "1" });
    store.commit({ a: [], b: "2" });
    expect(calls).toEqual([]);
    await tick();
    expect(calls).toEqual([[]]);
    store.commit({ a: [], b: "2" });
    await tick();
    expect(calls).toHaveLength(1);
    store.touch();
    await tick();
    expect(calls).toHaveLength(2);
  });

  it("stops notifying after unsubscribe and after dispose", async () => {
    const store = make();
    let n = 0;
    const off = store.subscribe(() => n++);
    off();
    store.commit({ a: [], b: "1" });
    await tick();
    expect(n).toBe(0);
    store.subscribe(() => n++);
    store.commit({ a: [], b: "2" });
    store.dispose();
    await tick();
    expect(n).toBe(0);
  });

  it("selects a part that stays identical until it changes, and notifies only then", async () => {
    const store = make();
    const part = store.select((s) => s.a);
    const first = part.get();
    let n = 0;
    part.subscribe(() => n++);
    store.commit({ a: [{ n: 1 }, { n: 2 }], b: "other" });
    await tick();
    expect(part.get()).toBe(first);
    expect(n).toBe(0);
    store.commit({ a: [{ n: 1 }, { n: 9 }], b: "other" });
    await tick();
    expect(part.get()).not.toBe(first);
    expect(part.get()[0]).toBe(first[0]);
    expect(n).toBe(1);
  });
});
