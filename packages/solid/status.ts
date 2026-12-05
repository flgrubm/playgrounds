/**
 * The words a playground shows about itself (docs/plan.md D69, D81): the
 * status line's text, and the sizes in the Run button. Plain functions of the
 * model's state, so a page's own UI may use them too. Each takes the
 * translator to speak with; without one, the page's language.
 */
import { createTranslator, resolveLanguage, type Translator } from "../core/i18n.ts";
import type { Playground } from "../core/playground.ts";

const pageLanguage = () => createTranslator(resolveLanguage());

/** Bytes as the reader reads them: "840 kB", "2.8 MB". */
export function formatBytes(bytes: number, t: Translator = pageLanguage()): string {
  return t.bytes(bytes);
}

/** Milliseconds as a short phrase: "12 s", "1 min 5 s". */
export function formatSeconds(ms: number, t: Translator = pageLanguage()): string {
  return t.duration(ms);
}

/**
 * The line the playground shows while something takes time or went wrong
 * (part `status`): why the package did not load, the download, starting the
 * engine, the language server, why the engine failed. Empty when all is well.
 */
export function playgroundStatus(pg: Playground, t: Translator = pageLanguage()): string {
  const state = pg.state;
  const name = pg.language?.name ?? t("theLanguage");
  if (state.package === "failed") return state.error?.message ?? t("packageNotLoaded");
  switch (state.engine) {
    case "loading":
      return state.progress && state.progress.total > 0
        ? t("downloadingPercent", {
            name,
            percent: t.number(
              Math.min(1, Math.round((100 * state.progress.loaded) / state.progress.total) / 100),
              { style: "percent" },
            ),
          })
        : t("downloading", { name });
    case "starting":
      return t("starting", { name });
    case "restarting":
      return t("restarting", { name });
    case "failed":
      return state.error?.message ?? t("engineFailed");
  }
  if (state.engine === "ready" && state.server === "starting") return t("serverStarting");
  if (state.server === "failed") return state.error?.message ?? t("serverFailed");
  return "";
}

/** What an output's status line says while it runs: the step, and after 5 s the time passed. */
export function runningStatus(
  pg: Playground,
  output: string,
  now: number,
  t: Translator = pageLanguage(),
): string {
  const { step, since } = pg.progressOf(output);
  const passed = since === undefined ? 0 : now - since;
  const what = step ?? t("running");
  return passed >= 5000
    ? t("progressTime", { what, time: t.duration(passed) })
    : t("progress", { what });
}

/** An output's failure as words for the reader. */
export function failureText(
  snapshot: {
    status: string;
    error?: { message: string; step?: string; ms?: number };
  },
  t: Translator = pageLanguage(),
): string | undefined {
  if (snapshot.status === "timeout") {
    const step = snapshot.error?.step;
    const ms = snapshot.error?.ms;
    const time = ms ? t.duration(ms) : undefined;
    if (step && time) return t("timedOutStepOver", { step, time });
    if (step) return t("timedOutStep", { step });
    if (time) return t("timedOutOver", { time });
    return t("timedOut");
  }
  if (snapshot.status === "failed")
    return snapshot.error?.message
      ? t("couldNotRunWhy", { message: snapshot.error.message })
      : t("couldNotRun");
  if (snapshot.status === "cancelled") return t("stopped");
  return undefined;
}
