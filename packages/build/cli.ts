#!/usr/bin/env node
/**
 * The `playgrounds` command (docs/plan.md D67): what a language package's or a
 * site's author runs, in place of paths to scripts. Nix wraps the same
 * functions (`lib.checkLanguage`, `lib.checkExercises`).
 *
 *   playgrounds check <package-dir> [options.json] [--update <examples-dir>]
 *       The conformance kit on a built package. `options.json` holds the
 *       kit's options (docs/guide.md). With `--update`, the expected files
 *       the manifest names are written into `<examples-dir>`, not compared.
 *   playgrounds exercises <package-dir> <dir> [--output <id>] [--mode tests|gaps]
 *       The cells and exercises under `<dir>`, on the package.
 *   playgrounds precompute <site-dir> <playgrounds-dir>
 *       Fills each `<code-playground precompute>` of a built site.
 *   playgrounds compose <package-dir> (--code <file> [--setup <file>] [--prelude <file>]
 *                                      | --exercise <dir> [--part template|solution]) [--json]
 *       The document a host sends the package: the hidden parts, the manifest's
 *       terminator, then the code, and the line where the code starts.
 */
import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { checkExercises, discover, type ExerciseMode } from "../conformance/exercises.ts";
import { checkPackage, type KitOptions, report } from "../conformance/kit.ts";
import {
  composeDocument,
  formatIssues,
  type Manifest,
  manifestSchema,
  validate,
} from "../protocol/index.ts";
import { precomputeSite } from "./precompute.ts";

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
}

const USAGE = `usage: playgrounds <command> …
  check <package-dir> [options.json] [--update <examples-dir>]
  exercises <package-dir> <dir> [--output <id>] [--mode tests|gaps]
  precompute <site-dir> <playgrounds-dir>
  compose <package-dir> (--code <file> [--setup <file>] [--prelude <file>] | --exercise <dir> [--part template|solution]) [--json]`;

async function manifestOf(dir: string): Promise<Manifest> {
  const result = validate(
    manifestSchema,
    JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")),
  );
  if (!result.ok) throw new Error(`${dir}/manifest.json:\n${formatIssues(result.issues)}`);
  return result.value;
}

const read = (path: string | undefined) =>
  path === undefined ? Promise.resolve(undefined) : readFile(path, "utf8");

/** Runs one command; the exit status. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  const [command, ...rest] = argv;
  const usage = (message?: string) => {
    io.err(`${message ? `${message}\n` : ""}${USAGE}`);
    return 2;
  };
  try {
    switch (command) {
      case "check": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: { update: { type: "string" } },
        });
        const [dir, optionsFile] = positionals;
        if (!dir) return usage("check needs a package directory");
        const options = optionsFile
          ? (JSON.parse(await readFile(optionsFile, "utf8")) as KitOptions)
          : {};
        const findings = await checkPackage(dir, {
          ...options,
          ...(values.update === undefined ? {} : { update: values.update }),
        });
        io.out(report(findings));
        return findings.every((f) => f.ok) ? 0 : 1;
      }
      case "exercises": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: { output: { type: "string" }, mode: { type: "string" } },
        });
        const [dir, src] = positionals;
        const mode = values.mode ?? "tests";
        if (!dir || !src) return usage("exercises needs a package directory and a directory");
        if (mode !== "tests" && mode !== "gaps") return usage(`unknown mode ${mode}`);
        const findings = await checkExercises(dir, src, {
          mode: mode satisfies ExerciseMode,
          ...(values.output ? { checkOutput: values.output } : {}),
        });
        io.out(report(findings));
        const failed = findings.filter((f) => !f.ok).length;
        io.out(
          failed === 0
            ? `\n${findings.length} checks passed (${relative(process.cwd(), src) || src})`
            : `\n${failed} of ${findings.length} checks failed`,
        );
        return failed === 0 ? 0 : 1;
      }
      case "precompute": {
        const [site, playgrounds] = rest;
        if (!site || !playgrounds)
          return usage("precompute needs a site and a playgrounds directory");
        const { pages, playgrounds: n } = await precomputeSite(site, { playgrounds });
        io.out(`precomputed ${n} playgrounds on ${pages} pages`);
        return 0;
      }
      case "compose": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: {
            code: { type: "string" },
            setup: { type: "string" },
            prelude: { type: "string" },
            exercise: { type: "string" },
            part: { type: "string" },
            json: { type: "boolean" },
          },
        });
        const [dir] = positionals;
        if (!dir) return usage("compose needs a package directory");
        const manifest = await manifestOf(dir);
        let parts: { setup?: string | undefined; prelude?: string | undefined; code: string };
        if (values.exercise !== undefined) {
          const found = (await discover(values.exercise, manifest.extensions)).exercises;
          const exercise = found.find((e) => e.path === ".") ?? found[0];
          if (!exercise) return usage(`no exercise under ${values.exercise}`);
          const role = values.part ?? "template";
          if (role !== "template" && role !== "solution") return usage(`unknown part ${role}`);
          const file = (name: string | undefined) =>
            name === undefined ? undefined : join(values.exercise as string, exercise.path, name);
          const code = await read(file(exercise.files[role]));
          if (code === undefined) return usage(`the exercise has no ${role}`);
          parts = {
            setup: await read(file(exercise.files["setup"])),
            prelude: await read(file(exercise.files["prelude"])),
            code,
          };
        } else if (values.code !== undefined) {
          parts = {
            setup: await read(values.setup),
            prelude: await read(values.prelude),
            code: (await read(values.code)) as string,
          };
        } else return usage("compose needs --code or --exercise");
        const document = composeDocument(parts, manifest);
        io.out(
          values.json
            ? JSON.stringify(document)
            : `${document.text}\n-- the code starts at line ${document.firstLine} (from 0), offset ${document.codeStart}`,
        );
        return 0;
      }
      case undefined:
      case "help":
      case "--help":
        io.out(USAGE);
        return command === undefined ? 2 : 0;
      default:
        return usage(`unknown command ${command}`);
    }
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {
    out: (text) => console.log(text),
    err: (text) => console.error(text),
  });
}
