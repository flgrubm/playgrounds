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
 *   playgrounds headers <dir> --base <base> --for cloudflare|netlify|nginx|caddy
 *                       [--frame-ancestors <sources>] [--x-frame-options keep|detach]
 *       The header file for a playgrounds directory served under `<base>`
 *       (D68), from its `headers.json`, on the standard output.
 *   playgrounds verify <site-dir> --base <base> [--host cloudflare|netlify|nginx|caddy]
 *                      [--frame-ancestors <sources>] [--x-frame-options keep|detach]
 *       Checks a built site that holds the directory at `<base>`, as its host
 *       serves it (packages/build/verify.ts).
 *   playgrounds serve <dir> [--base <base>] [--port <n>] [--html-handling none|cloudflare]
 *                     [--precompressed]
 *       Serves a playgrounds directory with its headers (packages/serve).
 *   playgrounds compose <package-dir> (--code <file> [--setup <file>] [--prelude <file>]
 *                                      | --exercise <dir> [--part template|solution]) [--json]
 *       The document a host sends the package: the hidden parts, the manifest's
 *       terminator, then the code, and the line where the code starts.
 */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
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
import {
  HOSTS,
  type Host,
  rulesFor,
  type RenderOptions,
  renderFor,
  validateHeadersData,
} from "../headers/index.ts";
import { serveDirectory, toNodeHandler } from "../serve/index.ts";
import { precomputeSite } from "./precompute.ts";
import { verifySite } from "./verify.ts";

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
}

const USAGE = `usage: playgrounds <command> …
  check <package-dir> [options.json] [--update <examples-dir>]
  exercises <package-dir> <dir> [--output <id>] [--mode tests|gaps]
  precompute <site-dir> <playgrounds-dir>
  headers <dir> --base <base> --for cloudflare|netlify|nginx|caddy [--frame-ancestors <sources>] [--x-frame-options keep|detach]
  verify <site-dir> --base <base> [--host cloudflare|netlify|nginx|caddy] [--frame-ancestors <sources>] [--x-frame-options keep|detach]
  serve <dir> [--base <base>] [--port <n>] [--html-handling none|cloudflare] [--precompressed]
  compose <package-dir> (--code <file> [--setup <file>] [--prelude <file>] | --exercise <dir> [--part template|solution]) [--json]`;

async function manifestOf(dir: string): Promise<Manifest> {
  const result = validate(
    manifestSchema,
    JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")),
  );
  if (!result.ok) throw new Error(`${dir}/manifest.json:\n${formatIssues(result.issues)}`);
  return result.value;
}

const RENDER_FLAGS = {
  "frame-ancestors": { type: "string" },
  "x-frame-options": { type: "string" },
} as const;

/** `--frame-ancestors` and `--x-frame-options` as render options, or the problem as a string. */
function renderOptions(values: {
  "frame-ancestors"?: string | undefined;
  "x-frame-options"?: string | undefined;
}): Omit<RenderOptions, "base"> | string {
  const frameOptions = values["x-frame-options"];
  if (frameOptions !== undefined && frameOptions !== "keep" && frameOptions !== "detach")
    return `unknown --x-frame-options ${frameOptions}`;
  return {
    ...(values["frame-ancestors"] === undefined
      ? {}
      : { frameAncestors: values["frame-ancestors"] }),
    ...(frameOptions === undefined ? {} : { xFrameOptions: frameOptions }),
  };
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
      case "headers": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: { base: { type: "string" }, for: { type: "string" }, ...RENDER_FLAGS },
        });
        const [dir] = positionals;
        if (!dir || !values.base || !values.for)
          return usage("headers needs a directory, --base and --for");
        const host = values.for as Host;
        if (!HOSTS.includes(host)) return usage(`unknown host ${values.for}`);
        const render = renderOptions(values);
        if (typeof render === "string") return usage(render);
        const data = validateHeadersData(
          JSON.parse(await readFile(join(dir, "headers.json"), "utf8")),
        );
        io.out(renderFor(host, rulesFor(data, { base: values.base, ...render })).trimEnd());
        return 0;
      }
      case "verify": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: { base: { type: "string" }, host: { type: "string" }, ...RENDER_FLAGS },
        });
        const [site] = positionals;
        if (!site || !values.base) return usage("verify needs a site directory and --base");
        const host = (values.host ?? "cloudflare") as Host;
        if (!HOSTS.includes(host)) return usage(`unknown host ${host}`);
        const render = renderOptions(values);
        if (typeof render === "string") return usage(render);
        const findings = await verifySite(site, { base: values.base, host, ...render });
        io.out(report(findings));
        const failed = findings.filter((f) => !f.ok).length;
        io.out(failed === 0 ? `\n${findings.length} checks passed` : `\n${failed} checks failed`);
        return failed === 0 ? 0 : 1;
      }
      case "serve": {
        const { positionals, values } = parseArgs({
          args: rest,
          allowPositionals: true,
          options: {
            base: { type: "string" },
            port: { type: "string" },
            "html-handling": { type: "string" },
            precompressed: { type: "boolean" },
          },
        });
        const [dir] = positionals;
        if (!dir) return usage("serve needs a directory");
        const handling = values["html-handling"] ?? "none";
        if (handling !== "none" && handling !== "cloudflare")
          return usage(`unknown --html-handling ${handling}`);
        // The place for `--engines <dir>` later (D71): engines that run on this server.
        const handler = toNodeHandler(
          serveDirectory(dir, {
            ...(values.base === undefined ? {} : { base: values.base }),
            htmlHandling: handling,
            ...(values.precompressed ? { precompressed: true } : {}),
          }),
        );
        const server = createServer((request, response) => handler(request, response));
        const port = Number(values.port ?? 8080);
        await new Promise<void>((done) => server.listen(port, done));
        io.out(`serving ${dir} on http://localhost:${port}${values.base ?? "/"}`);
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
