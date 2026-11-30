/**
 * One Solid component per item kind (docs/protocol.md §5.3). Text is always
 * text: nothing an item says becomes markup, except highlighted code, whose
 * HTML the host's own highlighter writes from escaped text. Colours are
 * classes, never inline styles.
 */
import { createMemo, createResource, For, Match, onCleanup, Show, Switch } from "solid-js";
import { parseAnsi } from "../core/ansi.ts";
import { escapeHtml } from "../core/highlight.ts";
import type { Registry } from "../core/registry.ts";
import type { Diagnostic, Item, KindData, KnownKind, Tree } from "../protocol/index.ts";

type Data<K extends KnownKind> = KindData<K>;
/** An item's data, typed by its kind (the host has checked it, `checkItem`). */
const dataOf = <K extends KnownKind>(item: Item, _kind: K) => item.data as KindData<K>;

export function TextItem(props: { text: string }) {
  return <pre class="pg-item pg-item-text">{props.text}</pre>;
}

export function AnsiItem(props: { data: Data<"text/x-ansi"> }) {
  return (
    <pre class={`pg-item pg-item-ansi pg-${props.data.stream}`}>
      <For each={parseAnsi(props.data.text)}>
        {(run) => (run.classes ? <span class={run.classes}>{run.text}</span> : run.text)}
      </For>
    </pre>
  );
}

export function CodeItem(props: {
  data: Data<"application/vnd.playground.code+json">;
  registry: Registry;
}) {
  const [language] = createResource(
    () => props.data.language,
    (name) => props.registry.language(name).catch(() => undefined),
  );
  const html = createMemo(() => {
    const l = language();
    return l ? l.highlighter.toHtml(l.grammar, props.data.text) : escapeHtml(props.data.text);
  });
  return (
    <pre class="pg-item pg-item-code">
      <code innerHTML={html()} />
    </pre>
  );
}

export function TreeItem(props: { data: Tree }) {
  return (
    <ul class="pg-item pg-item-tree">
      <TreeNode node={props.data} />
    </ul>
  );
}

function TreeNode(props: { node: Tree }) {
  return (
    <li class={props.node.kind ? `pg-kind-${props.node.kind}` : undefined}>
      <Show
        when={props.node.children?.length}
        fallback={<span class="pg-tree-leaf">{props.node.label}</span>}
      >
        <details open>
          <summary>{props.node.label}</summary>
          <ul>
            <For each={props.node.children}>{(child) => <TreeNode node={child} />}</For>
          </ul>
        </details>
      </Show>
    </li>
  );
}

export function TableItem(props: { data: Data<"application/vnd.playground.table+json"> }) {
  return (
    <table class="pg-item pg-item-table">
      <thead>
        <tr>
          <For each={props.data.columns}>{(c) => <th scope="col">{c}</th>}</For>
        </tr>
      </thead>
      <tbody>
        <For each={props.data.rows}>
          {(row) => (
            <tr>
              <For each={row}>{(cell) => <td>{cell === null ? "" : String(cell)}</td>}</For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

const SEVERITY = ["", "error", "warning", "info", "hint"] as const;

export function DiagnosticsItem(props: { data: Diagnostic[] }) {
  return (
    <ul class="pg-item pg-item-diagnostics">
      <For each={props.data}>
        {(d) => (
          <li class={`pg-severity-${SEVERITY[d.severity ?? 1]}`}>
            <span class="pg-place">
              {d.range.start.line + 1}:{d.range.start.character + 1}
            </span>{" "}
            <span class="pg-message">{d.message}</span>
          </li>
        )}
      </For>
    </ul>
  );
}

export function VerdictsItem(props: { data: Data<"application/vnd.playground.verdicts+json"> }) {
  return (
    <ul class="pg-item pg-item-verdicts">
      <For each={props.data}>
        {(v) => (
          <li class={v.ok ? "pg-ok" : "pg-fail"}>
            <span class="pg-verdict" aria-hidden="true">
              {v.ok ? "✓" : "✗"}
            </span>
            <span class="pg-sr">{v.ok ? "Passed:" : "Failed:"}</span> {v.name}
            <Show when={v.message}>
              <pre class="pg-verdict-message">{v.message}</pre>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

/** An SVG as an image: its scripts never run, and it can reach nothing. */
export function SvgItem(props: { svg: string }) {
  const url = createMemo(() =>
    URL.createObjectURL(new Blob([props.svg], { type: "image/svg+xml" })),
  );
  onCleanup(() => URL.revokeObjectURL(url()));
  return <img class="pg-item pg-item-svg" src={url()} alt="" />;
}

/** A graph, until the host lays it out: its nodes and edges as a list. */
export function GraphItem(props: { data: Data<"application/vnd.playground.graph+json"> }) {
  const label = (id: string) => props.data.nodes.find((n) => n.id === id)?.label ?? id;
  return (
    <ul class="pg-item pg-item-graph">
      <For each={props.data.edges}>
        {(e) => (
          <li>
            {label(e.from)} → {label(e.to)}
            <Show when={e.label}> ({e.label})</Show>
          </li>
        )}
      </For>
    </ul>
  );
}

/** Any item, by its kind; `onAction` for the buttons it offers. */
export function ItemView(props: {
  item: Item;
  registry: Registry;
  onAction?: (action: string, args?: unknown) => void;
}) {
  const i = () => props.item;
  return (
    <div class="pg-item-frame">
      <Switch
        fallback={
          <p class="pg-item pg-item-unknown">
            This output needs a renderer the page does not have ({i().kind}).
          </p>
        }
      >
        <Match when={i().kind === "text/plain"}>
          <TextItem text={String(i().data)} />
        </Match>
        <Match when={i().kind === "text/x-ansi"}>
          <AnsiItem data={dataOf(i(), "text/x-ansi")} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.code+json"}>
          <CodeItem
            data={dataOf(i(), "application/vnd.playground.code+json")}
            registry={props.registry}
          />
        </Match>
        <Match when={i().kind === "application/vnd.playground.tree+json"}>
          <TreeItem data={dataOf(i(), "application/vnd.playground.tree+json")} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.table+json"}>
          <TableItem data={dataOf(i(), "application/vnd.playground.table+json")} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.diagnostics+json"}>
          <DiagnosticsItem data={dataOf(i(), "application/vnd.playground.diagnostics+json")} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.verdicts+json"}>
          <VerdictsItem data={dataOf(i(), "application/vnd.playground.verdicts+json")} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.graph+json"}>
          <GraphItem data={dataOf(i(), "application/vnd.playground.graph+json")} />
        </Match>
        <Match when={i().kind === "image/svg+xml"}>
          <SvgItem svg={String(i().data)} />
        </Match>
      </Switch>
      <Show when={i().actions?.length}>
        <div class="pg-actions">
          <For each={i().actions}>
            {(a) => (
              <button
                type="button"
                class="pg-action"
                onClick={() => props.onAction?.(a.id, a.args)}
              >
                {a.title}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
