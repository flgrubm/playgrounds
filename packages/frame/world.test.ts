import { describe, expect, it } from "vitest";
import { installWorld, type WorldScope } from "./world.ts";

/** A worker scope as `installWorld` sees it, and what the world refused. */
function world(files: Record<string, string> = { "a.txt": "A" }) {
  const refused: string[] = [];
  const scope = {
    addEventListener: () => {},
    removeEventListener: () => {},
    onmessage: null,
  } as unknown as WorldScope;
  const started = installWorld(scope, {
    files: new Map(Object.entries(files).map(([path, text]) => [path, new Blob([text])])),
    url: (path) => `blob:test/${path}`,
    refused: (what) => refused.push(what),
  });
  return { scope, started, refused };
}

describe("the worker's world", () => {
  it("answers fetch with the package's files and refuses anything else", async () => {
    const { scope, refused } = world();
    expect(await (await scope.fetch("a.txt")).text()).toBe("A");
    expect(await (await scope.fetch("./a.txt")).text()).toBe("A");
    expect(await (await scope.fetch("blob:test/a.txt")).text()).toBe("A");
    await expect(scope.fetch("https://example.org/")).rejects.toThrow(TypeError);
    expect(refused).toEqual(["https://example.org/"]);
  });

  it("is started at once when the entry waits for nothing", async () => {
    await expect(world().started()).resolves.toBeUndefined();
  });

  it("is not started before the promises the entry gave `starting` resolve", async () => {
    const { scope, started } = world();
    let release = () => {};
    scope.playground?.starting(new Promise<void>((resolve) => (release = resolve)));
    let done = false;
    const waiting = started().then(() => {
      done = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(done).toBe(false);
    release();
    await waiting;
    expect(done).toBe(true);
  });

  it("counts a promise added while it waits, and fails with a rejection", async () => {
    const { scope, started } = world();
    let reject = (_: Error) => {};
    scope.playground?.starting(
      Promise.resolve().then(() =>
        scope.playground?.starting(new Promise<void>((_, r) => (reject = r))),
      ),
    );
    const waiting = started();
    await new Promise((resolve) => setTimeout(resolve, 10));
    reject(new Error("no module"));
    await expect(waiting).rejects.toThrow("no module");
  });
});
