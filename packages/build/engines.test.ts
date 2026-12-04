import { cp, mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { remoteSpecSchema, sha256Hex, validate } from "../protocol/index.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { writeEngine } from "./engines.ts";

const echo = join(import.meta.dirname, "../conformance/fixtures/echo");

async function assembled(edit: (source: ManifestSource) => void = () => {}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "engines-"));
  await cp(echo, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  edit(source);
  await assemble(dir, source);
  return dir;
}

describe("writeEngine", () => {
  it("writes <id>.<sha256 of manifest.json>/ with the package and a remote.json that runs `worker world`", async () => {
    const dir = await assembled();
    const out = await mkdtemp(join(tmpdir(), "engines-out-"));
    const made = await writeEngine(dir, out, { hosted: ["/bin/node", "/x/cli.ts"] });
    expect(made.build).toBe(await sha256Hex(await readFile(join(dir, "manifest.json"))));
    expect(made.dir).toBe(join(out, `echo.${made.build}`));
    const spec = validate(
      remoteSpecSchema,
      JSON.parse(await readFile(join(made.dir, "remote.json"), "utf8")),
    );
    expect(spec.ok && spec.value).toMatchObject({
      remote: 1,
      id: "echo",
      build: made.build,
      workers: {
        server: { command: ["/bin/node", "/x/cli.ts", "worker", "world", "{engine}", "server"] },
      },
    });
    expect((await stat(join(made.dir, "server.js"))).isFile()).toBe(true);
  });

  it("refuses a worker that declares remote and has no entry", async () => {
    const dir = await assembled((source) => {
      (source.workers[0] as ManifestSource["workers"][number]).remote = { build: "a".repeat(64) };
    });
    await expect(
      writeEngine(dir, await mkdtemp(join(tmpdir(), "engines-out-")), { hosted: ["n"] }),
    ).rejects.toThrow(/needs an entry/);
  });
});
