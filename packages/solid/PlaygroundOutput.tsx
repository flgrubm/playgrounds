/**
 * One output of a playground, on its own (docs/plan.md D40): its status and
 * items, and with `controls` its title and a Run button. `<Playground>`'s tab
 * view shows the selected output with it; a site places any output anywhere
 * with it, or with `<code-playground-output>`.
 *
 * Shown, an output that runs on change or on demand is produced once the
 * engine runs and it is empty; Run produces the others. The engine runs only
 * after the reader's action (D5).
 */
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, For, Show } from "solid-js";
import type { Registry } from "../core/registry.ts";
import type { Playground } from "./create-playground.ts";
import { ItemView, type Linker } from "./items.tsx";

export interface PlaygroundOutputProps {
  playground: Playground;
  /** The output's id, as the package's manifest declares it. */
  output: string;
  /** Where custom kinds' renderers come from: the playground's registry. */
  registry: Registry;
  /** Show the output's title, and a Run button if Run or demand produces it. */
  controls?: boolean;
  class?: string;
  /** `tabpanel` inside the tab view. */
  role?: JSX.HTMLAttributes<HTMLDivElement>["role"];
  /** The tab view's wiring: the pane's id, and the id of the tab that names it. */
  id?: string;
  labelledBy?: string;
}

const STATUS_WORDS: Record<string, string> = {
  running: "Running…",
  timeout: "Stopped: it ran too long. The engine was restarted.",
  failed: "Could not run.",
};

export function PlaygroundOutput(props: PlaygroundOutputProps) {
  const pg = () => props.playground;
  const decl = () => pg().outputs().find((o) => o.id === props.output);
  const status = () => pg().status(props.output);
  /** Outputs link to the editor's document (D39). */
  const linker: Linker = {
    show: (ranges, scroll) => pg().link(ranges, scroll),
    hovered: () => pg().hovered(),
    lineOffset: () => pg().lineOffset(),
    linked: () => pg().linked(),
    marked: () => pg().marked(),
  };

  /** The trigger to produce this output by now, if it is shown empty and the engine runs. */
  const due = createMemo(() => {
    const o = decl();
    if (!o || o.triggers.includes("run") || pg().state().kind !== "ready") return undefined;
    if (pg().items(props.output).length > 0 || status() !== "idle") return undefined;
    return o.triggers.includes("change") ? "change" : "demand";
  });
  createEffect(
    () => ({ trigger: due(), playground: pg(), output: props.output }),
    ({ trigger, playground, output }) => {
      if (trigger) void playground.run(output, trigger);
    },
  );

  const runnable = () => {
    const triggers = decl()?.triggers ?? [];
    return triggers.includes("run") || triggers.includes("demand");
  };

  return (
    <div
      class={["pg-output", props.class]}
      part="output"
      id={props.id}
      role={props.role}
      {...(props.labelledBy ? { "aria-labelledby": props.labelledBy } : {})}
      aria-live="polite"
      data-output={props.output}
      data-status={status()}
    >
      <Show when={props.controls && decl()}>
        <div class="pg-pane-toolbar" part="toolbar">
          <span class="pg-pane-title" part="title">
            {decl()?.title}
          </span>
          <Show when={runnable()}>
            <button
              type="button"
              class="pg-run"
              part="run"
              disabled={status() === "running" || pg().state().kind === "loading"}
              onClick={() => void pg().run(props.output)}
            >
              {pg().state().kind === "loading" ? "Loading…" : "Run"}
            </button>
          </Show>
        </div>
      </Show>
      <Show when={STATUS_WORDS[status()]}>
        <p class={["pg-status", `pg-status-${status()}`]} part="status">
          {STATUS_WORDS[status()]}
          <Show when={pg().message(props.output)}>
            {" "}
            <span class="pg-message">{pg().message(props.output)}</span>
          </Show>
        </p>
      </Show>
      <For each={pg().items(props.output)}>
        {(item) => (
          <ItemView
            item={item}
            registry={props.registry}
            language={pg().language()}
            linker={linker}
            {...(pg().inert(item)
              ? {}
              : {
                  onAction: (action: string, args?: unknown) =>
                    void pg().act(props.output, item, action, args),
                })}
          />
        )}
      </For>
    </div>
  );
}
