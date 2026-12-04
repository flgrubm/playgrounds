// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The command lines' view of a sandbox (`playgrounds serve --sandbox`, the
 * remote's own `cli.ts`): a name and a few paths in, a `Sandbox` out; and a
 * limits file in, `RemoteLimits` out.
 */
import { readFile } from "node:fs/promises";
import { bubblewrap } from "./bubblewrap.ts";
import { type Sandbox, unsafeProcess } from "./sandbox.ts";
import type { RemoteLimits } from "./server.ts";

export const SANDBOX_NAMES = ["bubblewrap", "unsafe-process"] as const;

export interface SandboxFlags {
  sandbox?: string | undefined;
  /** The seccomp filter file (bubblewrap); default `$PLAYGROUNDS_SECCOMP`. */
  seccomp?: string | undefined;
  /** The `bwrap` program; default `$PLAYGROUNDS_BWRAP` or `bwrap` on PATH. */
  bwrap?: string | undefined;
  /** The cgroup for jails; default the delegated one. */
  cgroup?: string | undefined;
}

/** The sandbox a flag names; throws with the fix when it cannot be made. */
export function sandboxFromFlags(flags: SandboxFlags): Sandbox {
  switch (flags.sandbox) {
    case "unsafe-process":
      return unsafeProcess();
    case "bubblewrap": {
      const seccomp = flags.seccomp ?? process.env["PLAYGROUNDS_SECCOMP"];
      if (!seccomp)
        throw new Error(
          "--sandbox bubblewrap needs the seccomp filter: --seccomp <file> (or PLAYGROUNDS_SECCOMP); the Nix package holds one",
        );
      const bwrap = flags.bwrap ?? process.env["PLAYGROUNDS_BWRAP"];
      return bubblewrap({
        seccomp,
        ...(bwrap ? { bwrap } : {}),
        ...(flags.cgroup ? { cgroupRoot: flags.cgroup } : {}),
      });
    }
    default:
      throw new Error(
        `--sandbox is one of ${SANDBOX_NAMES.join(", ")}${flags.sandbox ? `, not ${flags.sandbox}` : ""}`,
      );
  }
}

/**
 * Limits from a JSON file: any of `RemoteLimits`' fields, and `defaults` and
 * `caps` as partial objects that are merged into the built-in ones.
 */
export async function readLimits(file: string): Promise<Partial<RemoteLimits>> {
  const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    throw new Error(`${file}: limits are a JSON object`);
  return parsed as Partial<RemoteLimits>;
}
