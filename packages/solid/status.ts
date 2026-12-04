/**
 * The words a playground shows about itself (docs/plan.md D69): the status
 * line's text, and the sizes in the Run button. Plain functions of the model's
 * state, so a page's own UI may use them too.
 */
import type { Playground } from "../core/playground.ts";

/** Bytes as the reader reads them: "840 kB", "2.8 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;
}

/** Seconds as a short phrase: "12 s", "1 min 5 s". */
export function formatSeconds(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

/**
 * The line the playground shows while something takes time or went wrong
 * (part `status`): why the package did not load, the download, starting the
 * engine, the language server, why the engine failed. Empty when all is well.
 */
export function playgroundStatus(pg: Playground): string {
  const state = pg.state;
  const name = pg.language?.name ?? "the language";
  if (state.package === "failed") return state.error?.message ?? "The package did not load.";
  switch (state.engine) {
    case "loading":
      return state.progress && state.progress.total > 0
        ? `Downloading ${name}… ${Math.min(100, Math.round((100 * state.progress.loaded) / state.progress.total))}%`
        : `Downloading ${name}…`;
    case "starting":
      return `Starting ${name}…`;
    case "restarting":
      return `Restarting ${name}…`;
    case "failed":
      return state.error?.message ?? "The engine could not start.";
  }
  if (state.engine === "ready" && state.server === "starting")
    return "Starting the language server…";
  if (state.server === "failed") return state.error?.message ?? "The language server failed.";
  return "";
}

/** What an output's status line says while it runs: the step, and after 5 s the time passed. */
export function runningStatus(pg: Playground, output: string, now: number): string {
  const { step, since } = pg.progressOf(output);
  const passed = since === undefined ? 0 : now - since;
  const what = step ?? "Running";
  return passed >= 5000 ? `${what}… ${formatSeconds(passed)}` : `${what}…`;
}

/** An output's failure as words for the reader. */
export function failureText(snapshot: {
  status: string;
  error?: { message: string; step?: string; ms?: number };
}): string | undefined {
  if (snapshot.status === "timeout")
    return `Stopped: ${snapshot.error?.step ? `${snapshot.error.step} took` : "it took"} too long${snapshot.error?.ms ? ` (over ${formatSeconds(snapshot.error.ms)})` : ""}. The engine was restarted.`;
  if (snapshot.status === "failed")
    return `Could not run${snapshot.error?.message ? `: ${snapshot.error.message}` : "."}`;
  if (snapshot.status === "cancelled") return "Stopped.";
  return undefined;
}
