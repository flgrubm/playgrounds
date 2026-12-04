#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `node packages/remote/cli.ts <engines-dir>… --origin <origin>… --unsafe-process
 * [--listen <host:port>]`: a remote over directories of engines
 * (`playgrounds engines`). Until the jail exists only the `unsafeProcess`
 * sandbox is built, so it listens on loopback, makes a ticket secret at start
 * and prints it once on stdout (`secret <hex>`), for a harness to read
 * (docs/plan.md D71). `playgrounds serve --engines` does the same beside a
 * built directory; this one needs no build package, for harnesses.
 */
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { listen } from "./listen.ts";
import { unsafeProcess } from "./sandbox.ts";

const USAGE =
  "usage: cli.ts <engines-dir>… --unsafe-process [--origin <origin>]… [--listen <host:port>] [--secret-file <file>]";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    "unsafe-process": { type: "boolean" },
    origin: { type: "string", multiple: true },
    listen: { type: "string" },
    "secret-file": { type: "string" },
  },
});
if (positionals.length === 0 || !values["unsafe-process"]) {
  console.error(
    `${USAGE}\nno jail is built yet: the only sandbox is --unsafe-process, which listens on loopback only`,
  );
  process.exit(2);
}
const at = (values.listen ?? "127.0.0.1:0").match(/^(.*):(\d+)$/);
if (!at) {
  console.error(USAGE);
  process.exit(2);
}
try {
  const secret = values["secret-file"]
    ? new Uint8Array(Buffer.from((await readFile(values["secret-file"], "utf8")).trim(), "hex"))
    : undefined;
  const listening = await listen({
    engines: positionals,
    origins: values.origin ?? [],
    sandbox: unsafeProcess(),
    host: (at[1] as string).replace(/^\[(.*)\]$/, "$1"),
    port: Number(at[2]),
    ...(secret ? { token: { secret, required: true } } : {}),
    log: (event) => console.error(JSON.stringify(event)),
  });
  console.log(`listening ${listening.url}`);
  // Printed once, and only when it was made here.
  if (!secret && listening.secret)
    console.log(`secret ${Buffer.from(listening.secret).toString("hex")}`);
  const stop = () => {
    void listening.remote
      .drain(5000)
      .then(() => listening.close())
      .then(() => process.exit(0));
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
