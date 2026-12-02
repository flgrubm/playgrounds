/**
 * The run worker of the Prolog package: serves the `run` output with a fresh
 * SWI-Prolog (swipl.ts). It consults the document, which runs its directives
 * as SWI-Prolog does and prints what they write, then answers each query the
 * document states as `?- Goal.` (and a `:- initialization(main, main).` goal),
 * in order: the query echoed as code, what the goal printed, and its answers
 * as a table, one column per variable and one row per answer, or `true.` and
 * `false.`.
 *
 * The status is `error` if loading or a query raised an error, or the program
 * called `halt` with a status other than 0. A query is stopped after 300
 * million inferences, and after the first 100 answers.
 */
import type { Item, OutputDecl } from "../../packages/protocol/index.ts";
import { serve } from "../../packages/worker/index.ts";
import { between, range, splitLines } from "./positions.ts";
import { boot, fresh, Halted, type Stream } from "./swipl.ts";

const MAX_ANSWERS = 100;
const INFERENCES = "300 million";

interface Config {
  outputs: OutputDecl[];
}

interface Loaded {
  errors: number;
  queries: {
    n: number;
    main: boolean;
    file: string;
    text: string;
    start: [number, number];
    end: [number, number];
  }[];
}

interface Solved {
  status: "true" | "false" | "error" | "limit";
  vars: string[];
  rows?: string[][];
  residuals?: string[];
  more: boolean;
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

const MAIN = "/work/main.pl";

function start(config: Config) {
  serve({
    name: "swipl",
    outputs: config.outputs,
    produce: {
      run: async ({ document, context, emit }) => {
        // Hidden and visible context files first, then the document. Messages
        // name it `main.pl`, whatever the page calls the document.
        const files: Record<string, string> = {};
        const order: string[] = [];
        context
          .filter((c) => c.role === "prelude" || c.role === "setup")
          .forEach((c, i) => {
            const path = `/work/part${i}.pl`;
            files[path] = c.text;
            order.push(path);
          });
        files[MAIN] = document.text;
        order.push(MAIN);

        let pending: { stream: Stream; text: string } | undefined;
        let flushed = performance.now();
        const flush = () => {
          if (pending === undefined) return;
          const item: Item = { kind: "text/x-ansi", data: pending };
          pending = undefined;
          flushed = performance.now();
          emit([item]);
        };
        let failed = false;
        const write = (stream: Stream, text: string) => {
          if (pending !== undefined && pending.stream !== stream) flush();
          pending = { stream, text: (pending?.text ?? "") + text };
          if (performance.now() - flushed > 40) flush();
        };
        const note = (text: string) => {
          flush();
          write("stderr", text);
          flush();
        };

        try {
          const prolog = await fresh(files, { write });
          const loaded = prolog.call("load", "run", order) as Loaded;
          if (loaded.errors > 0) failed = true;
          prolog.flush();
          flush();

          const lines = splitLines(document.text);
          for (const query of loaded.queries) {
            // A query of the document stands for its text; one of a context file has none.
            const own = query.file === "main.pl";
            const source = own ? range(lines, query.start, query.end) : undefined;
            const at = source ? { source } : {};
            // The echo comes first: the query's own output follows it.
            if (!query.main)
              emit([
                {
                  kind: "application/vnd.playground.code+json",
                  data: { language: "prolog", text: source ? between(lines, source) : query.text },
                  ...at,
                },
              ]);
            const solved = prolog.call("solve", query.n, MAX_ANSWERS) as Solved;
            prolog.flush();
            flush();
            if (solved.status !== "true" && solved.status !== "false") failed = true;
            if (solved.status === "limit")
              note(`Stopped after ${INFERENCES} inferences: the query may not terminate.\n`);
            if (solved.status === "error" || solved.status === "limit") continue;
            if (solved.status === "false") {
              emit([{ kind: "text/plain", data: "false.\n", ...at }]);
            } else {
              const rows = solved.rows ?? [];
              const residuals = solved.residuals ?? [];
              // A variable the answers leave unbound has nothing to show.
              const shown = solved.vars
                .map((_, column) => column)
                .filter((column) => rows.some((row) => row[column] !== solved.vars[column]));
              const constrained = residuals.some((r) => r !== "");
              if (shown.length === 0 && !constrained) {
                if (!query.main) emit([{ kind: "text/plain", data: "true.\n", ...at }]);
              } else {
                const columns = shown.map((column) => solved.vars[column] as string);
                const items: Item[] = [
                  {
                    kind: "application/vnd.playground.table+json",
                    data: {
                      columns: constrained ? [...columns, "constraints"] : columns,
                      rows: rows.map((row, i) => {
                        const cells = shown.map((column) => row[column] as string);
                        return constrained ? [...cells, residuals[i] ?? ""] : cells;
                      }),
                    },
                    ...at,
                  },
                ];
                if (solved.more)
                  items.push({
                    kind: "text/plain",
                    data: `More answers exist; the first ${MAX_ANSWERS} are shown.\n`,
                    ...at,
                  });
                emit(items);
              }
            }
          }
        } catch (error) {
          if (!(error instanceof Halted)) throw error;
          flush();
          if (error.status !== 0) {
            failed = true;
            note(`% halt(${error.status})\n`);
          }
        } finally {
          flush();
        }
        return failed ? "error" : "ok";
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
void boot();
