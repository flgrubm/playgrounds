/**
 * The Run button (docs/plan.md D12, D81): its label says what the first press
 * downloads. A check-only package has "Activate" until its server runs.
 */
import { Show } from "solid-js";
import { useMessages } from "../messages.ts";
import type { ToolbarItemProps } from "./context.ts";

export function Run(props: ToolbarItemProps) {
  const t = useMessages();
  const ctx = () => props.ctx;
  /** A check-only package's button goes once its server runs. */
  const shown = () => ctx().runs() || ctx().pg.state.server !== "ready";
  const label = () => {
    const { pg } = ctx();
    const name = pg.language?.name ?? ctx().language() ?? "";
    if (ctx().loading()) return t("loadingLanguage", { name });
    const runs = ctx().runs();
    if (pg.state.engine === "idle" && pg.language)
      return t(runs ? "runSized" : "activateSized", {
        name,
        size: t.bytes(pg.language.download),
      });
    return t(runs ? "run" : "activate");
  };
  return (
    <Show when={shown()}>
      <button
        type="button"
        class="pg-run"
        part="run"
        disabled={ctx().running() || ctx().loading()}
        onClick={() => {
          // A press kept on the island (see Playground) is this one.
          ctx().host().closest("astro-island")?.removeAttribute("data-pg-pressed");
          ctx().showRunTab();
          void ctx().pg.run(undefined, { by: "reader" }).catch(() => {});
        }}
      >
        {label()}
      </button>
    </Show>
  );
}
