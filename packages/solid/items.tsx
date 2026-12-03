/**
 * One Solid component per item kind (docs/protocol.md §5.3). Text is always
 * text: nothing an item says becomes markup, except highlighted code, whose
 * HTML the host's own highlighter writes from escaped text. Colours are
 * classes, never inline styles.
 */
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  createUniqueId,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from "solid-js";
import { parseAnsi } from "../core/ansi.ts";
import { edgePath, graphSvg, labelPoint, layoutGraph } from "../core/graph.ts";
import { escapeHtml } from "../core/highlight.ts";
import type { Language, Registry } from "../core/registry.ts";
import { htmlRenderer, renderInFrame } from "../core/render-host.ts";
import { offsetIn, rangeHas, rangesOverlap } from "../core/ranges.ts";
import { themeSvgFor } from "../core/svg.ts";
import type { Diagnostic, Item, KindData, KnownKind, Range, Tree } from "../protocol/index.ts";

/**
 * What an item links to: the playground's document (D39). Hovering or
 * focusing a part of an output with a range marks that range in the editor;
 * a click scrolls it into view.
 *
 * Events with a `relatedTarget` (mouseover, focusin, focusout) are listened
 * to on the element (`on:`), not delegated as Solid's `on…` are: inside the
 * element's shadow root, a move between two of its nodes never reaches the
 * document, where Solid listens.
 */
export interface Linker {
  /** Marks document ranges (none clears them); `scroll` brings the first into view. */
  show(ranges: readonly Range[], scroll?: boolean): void;
  /** The document position under the pointer in the editor, if any. */
  hovered(): { line: number; character: number } | undefined;
  /** Lines of the document before the reader's code: places are shown from the code (D49). */
  lineOffset?(): number;
  /** The ranges an output links to now: a part overlapping one is marked too (D52). */
  linked?(): readonly Range[];
  /** The ranges the page marks: a part overlapping one is marked until they change (D52). */
  marked?(): readonly Range[];
}

/** Whether a part with `range` is linked now (hover, here or in another output) or marked by the page. */
function linkState(linker: Linker | undefined, range: Range) {
  const hovered = linker?.hovered();
  return {
    linked:
      (!!hovered && rangeHas(range, hovered)) ||
      (linker?.linked?.() ?? []).some((r) => rangesOverlap(r, range)),
    marked: (linker?.marked?.() ?? []).some((r) => rangesOverlap(r, range)),
  };
}

/**
 * Handlers that link an element to a range of the document, for spreading
 * onto it; `pg-linked` while the pointer in the editor is in that range.
 */
function linkTo(linker: Linker | undefined, range: Range | undefined) {
  if (!linker || !range) return {};
  const on = () => linker.show([range]);
  const off = () => linker.show([]);
  const state = linkState(linker, range);
  return {
    classList: { "pg-linkable": true, "pg-linked": state.linked, "pg-marked": state.marked },
    tabindex: 0,
    onMouseEnter: on,
    onMouseLeave: off,
    onFocus: on,
    onBlur: off,
    onClick: (event: MouseEvent) => {
      event.stopPropagation();
      linker.show([range], true);
    },
  };
}

/**
 * Splits the text nodes under `root` at the mappings' ranges (offsets in the
 * text `root` shows) and wraps each mapped piece in a `<span class="pg-map">`
 * whose `data-maps` lists the mappings it is in. Only text is split: the
 * highlighter's markup stays as it was.
 */
export function wrapMappings(
  root: Element, ranges: readonly { from: number; to: number }[]): void {
  const cuts = [...new Set(ranges.flatMap((r) => [r.from, r.to]))].sort((a, b) => a - b);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  let offset = 0;
  for (const node of texts) {
    const start = offset;
    offset += node.data.length;
    const pieces: Text[] = [];
    let rest = node;
    let restStart = start;
    for (const cut of cuts.filter((c) => c > start && c < offset)) {
      const tail = rest.splitText(cut - restStart);
      pieces.push(rest);
      rest = tail;
      restStart = cut;
    }
    pieces.push(rest);
    let at = start;
    for (const piece of pieces) {
      const maps = ranges.flatMap((r, i) => (r.from <= at && at < r.to ? [i] : []));
      if (maps.length > 0) {
        const span = document.createElement("span");
        span.className = "pg-map";
        span.dataset["maps"] = maps.join(" ");
        span.tabIndex = 0;
        piece.replaceWith(span);
        span.append(piece);
      }
      at += piece.data.length;
    }
  }
}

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

/**
 * Code, highlighted by its language's grammar. Its `mappings` link ranges of
 * this text with ranges of the document, both ways: hovering a mapped piece
 * marks its document range (a click scrolls to it), and the pointer over the
 * document marks the pieces mapped from there.
 */
export function CodeItem(props: {
  data: Data<"application/vnd.playground.code+json">;
  registry: Registry;
  linker?: Linker | undefined;
}) {
  const [language] = createResource(
    () => props.data.language,
    (name) => props.registry.language(name).catch(() => undefined),
  );
  const html = createMemo(() => {
    const l = language();
    return l ? l.highlighter.toHtml(l.grammar, props.data.text) : escapeHtml(props.data.text);
  });
  let code!: HTMLElement;
  /** The mappings hovered here, as indices; none when the pointer is elsewhere. */
  const [here, setHere] = createSignal<number[]>([]);
  createEffect(() => {
    code.innerHTML = html();
    const mappings = props.data.mappings ?? [];
    if (!props.linker || mappings.length === 0 || code.textContent !== props.data.text) return;
    const text = props.data.text;
    wrapMappings(
      code,
      mappings.map((m) => ({ from: offsetIn(text, m.from.start), to: offsetIn(text, m.from.end) })),
    );
  });
  // The pieces to mark: those hovered here, and those whose document range is
  // linked now (the editor's pointer, a part hovered in any output) or marked.
  createEffect(() => {
    const mappings = props.data.mappings ?? [];
    const states = mappings.map((m) => linkState(props.linker, m.to));
    const linked = new Set([...here(), ...states.flatMap((s, i) => (s.linked ? [i] : []))]);
    const marked = new Set(states.flatMap((s, i) => (s.marked ? [i] : [])));
    html();
    for (const span of code.querySelectorAll<HTMLElement>(".pg-map")) {
      const maps = (span.dataset["maps"] ?? "").split(" ").map(Number);
      span.classList.toggle("pg-linked", maps.some((i) => linked.has(i)));
      span.classList.toggle("pg-marked", maps.some((i) => marked.has(i)));
    }
  });
  const mapsAt = (target: EventTarget | null): number[] => {
    const span = target instanceof Element ? target.closest<HTMLElement>(".pg-map") : null;
    return span ? (span.dataset["maps"] ?? "").split(" ").map(Number) : [];
  };
  const show = (maps: number[], scroll = false) => {
    const mappings = props.data.mappings ?? [];
    setHere(maps);
    props.linker?.show(
      maps.flatMap((i) => (mappings[i] ? [mappings[i].to] : [])),
      scroll,
    );
  };
  return (
    <pre class="pg-item pg-item-code">
      <code
        ref={code}
        on:mouseover={(e) => {
          const maps = mapsAt(e.target);
          if (maps.join() !== here().join()) show(maps);
        }}
        onMouseLeave={() => show([])}
        on:focusin={(e) => show(mapsAt(e.target))}
        on:focusout={() => show([])}
        onClick={(e) => {
          const maps = mapsAt(e.target);
          if (maps.length > 0) show(maps, true);
        }}
        onKeyDown={(e) => {
          const maps = mapsAt(e.target);
          if (e.key === "Enter" && maps.length > 0) show(maps, true);
        }}
      />
    </pre>
  );
}

/** A tree; a node with a `range` links to that part of the document. */
export function TreeItem(props: { data: Tree; linker?: Linker | undefined }) {
  return (
    <ul class="pg-item pg-item-tree">
      <TreeNode node={props.data} linker={props.linker} />
    </ul>
  );
}

function TreeNode(props: { node: Tree; linker?: Linker | undefined }) {
  const link = () => linkTo(props.linker, props.node.range);
  return (
    <li class={props.node.kind ? `pg-kind-${props.node.kind}` : undefined}>
      <Show
        when={props.node.children?.length}
        fallback={
          <span class="pg-tree-leaf" {...link()}>
            {props.node.label}
          </span>
        }
      >
        <details open>
          <summary {...link()} tabindex={undefined}>
            {props.node.label}
          </summary>
          <ul>
            <For each={props.node.children}>
              {(child) => <TreeNode node={child} linker={props.linker} />}
            </For>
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

/** A place as the reader counts lines: from the code, or "prelude" before it (D49). */
function place(at: { line: number; character: number }, linker: Linker | undefined): string {
  const line = at.line + 1 - (linker?.lineOffset?.() ?? 0);
  return line > 0 ? `${line}:${at.character + 1}` : "prelude";
}

/** Diagnostics, each linked to its range of the document. */
export function DiagnosticsItem(props: { data: Diagnostic[]; linker?: Linker | undefined }) {
  return (
    <ul class="pg-item pg-item-diagnostics">
      <For each={props.data}>
        {(d) => (
          <li class={`pg-severity-${SEVERITY[d.severity ?? 1]}`} {...linkTo(props.linker, d.range)}>
            <span class="pg-place">{place(d.range.start, props.linker)}</span>{" "}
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

/**
 * An SVG as an image: its scripts never run, and it can reach nothing. Its
 * `var(--pg-…)` and `currentColor` take the page's values where it is shown
 * (core/svg.ts), again when the colour scheme or a theme attribute changes.
 */
export function SvgItem(props: { svg: string }) {
  let img!: HTMLImageElement;
  const [theme, setTheme] = createSignal(0);
  const [url, setUrl] = createSignal<string>();
  let shown = "";
  createEffect(() => {
    theme();
    const themed = img.isConnected ? themeSvgFor(props.svg, img) : props.svg;
    if (themed === shown && url()) return;
    shown = themed;
    const previous = url();
    setUrl(URL.createObjectURL(new Blob([themed], { type: "image/svg+xml" })));
    if (previous) URL.revokeObjectURL(previous);
  });
  onMount(() => {
    const again = () => setTheme((n) => n + 1);
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", again);
    // A site switches its theme with an attribute on an ancestor: the
    // element, the page's root, or one between.
    const observer = new MutationObserver(again);
    for (let node: Node | null = img; node; ) {
      if (node instanceof Element)
        observer.observe(node, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
      node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
    }
    again();
    onCleanup(() => {
      scheme.removeEventListener("change", again);
      observer.disconnect();
    });
  });
  onCleanup(() => {
    const u = url();
    if (u) URL.revokeObjectURL(u);
  });
  return <img class="pg-item pg-item-svg" ref={img} src={url()} alt="" />;
}

/**
 * A graph, laid out by the host (core/graph.ts) and drawn as SVG with classes.
 * It shrinks to fit down to three quarters of its size; a wider one scrolls in
 * its own box (`pg-graph-wide`), so its labels stay readable on a phone (D34).
 */
export function GraphItem(props: {
  data: Data<"application/vnd.playground.graph+json">;
  linker?: Linker | undefined;
}) {
  const [layout] = createResource(() => props.data, layoutGraph);
  /** Each graph has its own arrowhead: one id per page would end with the first graph shown. */
  const arrow = `pg-arrow-${createUniqueId()}`;
  const [space, setSpace] = createSignal(Number.POSITIVE_INFINITY);
  const observer = new ResizeObserver(([entry]) => {
    if (entry) setSpace(entry.contentRect.width);
  });
  onCleanup(() => observer.disconnect());
  const wide = () => (layout()?.width ?? 0) * 0.75 > space();
  /** Saves the graph as one standalone SVG file (core/graph.ts `graphSvg`). */
  const save = (button: HTMLElement) => {
    const l = layout();
    if (!l) return;
    const url = URL.createObjectURL(new Blob([graphSvg(l)], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "graph.svg";
    button.after(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Show when={layout()} fallback={<p class="pg-item pg-item-graph">Laying out the graph…</p>}>
      {(l) => (
        <>
        <button
          type="button"
          class="pg-graph-save"
          part="graph-save"
          onClick={(e) => save(e.currentTarget)}
        >
          Download SVG
        </button>
        <div
          class="pg-item pg-graph"
          classList={{ "pg-graph-wide": wide() }}
          ref={(box) => observer.observe(box)}
        >
        <svg
          class="pg-item-graph"
          viewBox={`0 0 ${l().width} ${l().height}`}
          width={l().width}
          height={l().height}
          role="img"
          aria-label={`A graph of ${l().nodes.length} nodes`}
        >
          <defs>
            <marker
              id={arrow}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path class="pg-graph-arrow" d="M0,0 L10,5 L0,10 z" />
            </marker>
          </defs>
          <For each={l().edges}>
            {(e) => (
              <g class="pg-graph-edge">
                <path d={edgePath(e.points)} marker-end={`url(#${arrow})`} />
                <Show when={e.label}>
                  <text
                    x={labelPoint(e.points)?.x}
                    y={labelPoint(e.points)?.y}
                  >
                    {e.label}
                  </text>
                </Show>
              </g>
            )}
          </For>
          <For each={l().nodes}>
            {(n) => (
              <g
                class={`pg-graph-node${n.kind ? ` pg-kind-${n.kind}` : ""}`}
                {...linkTo(props.linker, n.range)}
              >
                <rect
                  x={n.x - n.width / 2}
                  y={n.y - n.height / 2}
                  width={n.width}
                  height={n.height}
                  rx="4"
                />
                <text x={n.x} y={n.y} text-anchor="middle" dominant-baseline="central">
                  {n.label}
                </text>
              </g>
            )}
          </For>
        </svg>
        </div>
        </>
      )}
    </Show>
  );
}

/**
 * An item the page cannot draw itself (`text/html`, or a package's own
 * kind), drawn by its renderer in a sandboxed frame (D13).
 */
export function CustomItem(props: {
  item: Item;
  registry: Registry;
  language?: Language | undefined;
  onAction?: (action: string, args?: unknown) => void;
  /** The renderer links document ranges, and hears what is linked and marked (D53). */
  linker?: Linker | undefined;
}) {
  const [module] = createResource(
    () => ({ kind: props.item.kind, language: props.language }),
    async ({ kind, language }) =>
      kind === "text/html"
        ? htmlRenderer()
        : language
          ? props.registry.renderer(language, kind)
          : undefined,
  );
  let container!: HTMLDivElement;
  let frame: ReturnType<typeof renderInFrame> | undefined;
  /** Counts draws: one that a later draw overtook while it waited drops its frame. */
  let drawn = 0;
  let disposed = false;
  const links = () => ({
    linked: [...(props.linker?.linked?.() ?? [])],
    marked: [...(props.linker?.marked?.() ?? [])],
  });
  const draw = async (blob: Blob) => {
    const mine = ++drawn;
    const frameUrl = await props.registry.rendererFrame();
    if (mine !== drawn || disposed) return;
    frame?.close();
    frame = renderInFrame({
      container,
      frameUrl,
      module: blob,
      data: props.item.data,
      ...(props.onAction ? { onAction: props.onAction } : {}),
      onLink: (ranges, scroll) => props.linker?.show(ranges ?? [], scroll),
    });
    frame.links(links());
  };
  createEffect(() => {
    const blob = module();
    if (blob) void draw(blob);
  });
  // What is linked and marked now, for the renderer (D53).
  createEffect(() => {
    const now = links();
    frame?.links(now);
  });
  onCleanup(() => {
    disposed = true;
    frame?.close();
  });
  return (
    <div class="pg-item pg-item-custom" ref={container}>
      <Show when={module.state === "ready" && !module()}>
        <p class="pg-item-unknown">
          This output needs a renderer the page does not have ({props.item.kind}).
        </p>
      </Show>
    </div>
  );
}

/**
 * Any item, by its kind; `onAction` for the buttons it offers (without it
 * they are off). With `linker`, its `source` and its parts' ranges link to
 * the document.
 */
export function ItemView(props: {
  item: Item;
  registry: Registry;
  /** The language that produced it, whose renderers draw its own kinds. */
  language?: Language | undefined;
  onAction?: (action: string, args?: unknown) => void;
  linker?: Linker | undefined;
}) {
  const i = () => props.item;
  // The editor shows a part's ranges while one is hovered or focused, else
  // the item's source while the pointer or focus is on the item. One effect
  // decides, whatever order the events of the item and its part come in.
  const [part, setPart] = createSignal<readonly Range[]>([]);
  const [inside, setInside] = createSignal(false);
  const linker = (): Linker | undefined => {
    const outer = props.linker;
    if (!outer) return undefined;
    return {
      show: (ranges, scroll) => {
        setPart(ranges);
        if (scroll) outer.show(ranges, true);
      },
      hovered: () => outer.hovered(),
      ...(outer.lineOffset ? { lineOffset: () => outer.lineOffset?.() ?? 0 } : {}),
      ...(outer.linked ? { linked: () => outer.linked?.() ?? [] } : {}),
      ...(outer.marked ? { marked: () => outer.marked?.() ?? [] } : {}),
    };
  };
  let last = "[]";
  createEffect(() => {
    const source = i().source;
    const ranges = part().length > 0 ? part() : inside() && source ? [source] : [];
    const key = JSON.stringify(ranges);
    if (key === last) return;
    last = key;
    props.linker?.show(ranges);
  });
  const source = (on: boolean) => setInside(on);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the handlers only mark the document; focus within does the same for the keyboard.
    <div
      class="pg-item-frame"
      classList={{
        "pg-linked": !!i().source && !!props.linker && linkState(props.linker, i().source as Range).linked,
        "pg-marked": !!i().source && !!props.linker && linkState(props.linker, i().source as Range).marked,
      }}
      onMouseEnter={() => source(true)}
      onMouseLeave={() => source(false)}
      on:focusin={() => source(true)}
      on:focusout={() => source(false)}
    >
      <Switch
        fallback={
          <CustomItem
            item={i()}
            registry={props.registry}
            language={props.language}
            linker={linker()}
            {...(props.onAction ? { onAction: props.onAction } : {})}
          />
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
            linker={linker()}
          />
        </Match>
        <Match when={i().kind === "application/vnd.playground.tree+json"}>
          <TreeItem data={dataOf(i(), "application/vnd.playground.tree+json")} linker={linker()} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.table+json"}>
          <TableItem data={dataOf(i(), "application/vnd.playground.table+json")} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.diagnostics+json"}>
          <DiagnosticsItem
            data={dataOf(i(), "application/vnd.playground.diagnostics+json")}
            linker={linker()}
          />
        </Match>
        <Match when={i().kind === "application/vnd.playground.verdicts+json"}>
          <VerdictsItem data={dataOf(i(), "application/vnd.playground.verdicts+json")} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.graph+json"}>
          <GraphItem
            data={dataOf(i(), "application/vnd.playground.graph+json")}
            linker={linker()}
          />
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
                disabled={!props.onAction}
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
