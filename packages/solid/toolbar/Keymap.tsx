/** The Vim keys checkbox (docs/plan.md D33, D81). */
import { useMessages } from "../messages.ts";
import type { ToolbarItemProps } from "./context.ts";

export function Keymap(props: ToolbarItemProps) {
  const t = useMessages();
  return (
    <label class="pg-keymap" part="keymap">
      <input
        type="checkbox"
        checked={props.ctx.keymap() === "vim"}
        onChange={(event) =>
          props.ctx.model.setKeymap(event.currentTarget.checked ? "vim" : "default")
        }
      />{" "}
      {t("vimKeys")}
    </label>
  );
}
