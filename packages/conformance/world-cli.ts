#!/usr/bin/env node
/**
 * `world-cli.ts worker world <package-dir> <worker>`: the hosted world of
 * `playgrounds worker world` (../build/cli.ts) as a program of its own, with
 * nothing else behind it. A remote's engines name it as the hosted command
 * (`playgrounds engines --cli`), so that a jail's closure holds this file and
 * what it imports, and not the build tools with their npm packages.
 */
import { runWorld } from "./world-host.ts";

const [, , kind, world, dir, worker] = process.argv;
if (kind !== "worker" || world !== "world" || !dir || !worker) {
  console.error("usage: world-cli.ts worker world <package-dir> <worker>");
  process.exit(2);
}
process.exit(
  await runWorld(dir, worker, {
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
  }),
);
