/** The Reset button (docs/plan.md D81): the original code comes back. */
import { useMessages } from "../messages.ts";
import type { ToolbarItemProps } from "./context.ts";

export function Reset(props: ToolbarItemProps) {
  const t = useMessages();
  return (
    <button
      type="button"
      class="pg-reset"
      part="reset"
      onClick={() => void props.ctx.pg.reset().catch(() => {})}
    >
      {t("reset")}
    </button>
  );
}
