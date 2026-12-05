/**
 * The examples menu (docs/plan.md D81): the page's own examples, else the
 * package's. Choosing one replaces the code, or goes to `onExample`.
 */
import { For, Show } from "solid-js";
import { useMessages } from "../messages.ts";
import type { ToolbarItemProps } from "./context.ts";

export function Examples(props: ToolbarItemProps) {
  const t = useMessages();
  const ctx = () => props.ctx;
  return (
    <Show when={ctx().examples().length > 0}>
      <select
        class="pg-examples"
        part="examples"
        aria-label={t("examples")}
        onChange={(event) => {
          const chosen = ctx()
            .examples()
            .find((e) => e.id === event.currentTarget.value);
          const { pg } = ctx();
          const onExample = ctx().onExample();
          if (chosen && onExample) onExample(chosen);
          else if (chosen)
            pg.applyChanges([{ from: 0, to: pg.code.length, insert: chosen.code }], {
              as: "reader",
            });
          event.currentTarget.value = "";
        }}
      >
        <option value="">{t("examples")}</option>
        <For each={ctx().examples()}>{(e) => <option value={e.id}>{e.label}</option>}</For>
      </select>
    </Show>
  );
}
