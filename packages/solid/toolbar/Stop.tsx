/** The Stop button (docs/plan.md D81): there while a run is in progress. */
import { Show } from "solid-js";
import { useMessages } from "../messages.ts";
import type { ToolbarItemProps } from "./context.ts";

export function Stop(props: ToolbarItemProps) {
  const t = useMessages();
  return (
    <Show when={props.ctx.running()}>
      <button type="button" class="pg-stop" part="stop" onClick={() => props.ctx.pg.cancel()}>
        {t("stop")}
      </button>
    </Show>
  );
}
