/**
 * Proving step by step: a deduxit session behind items that carry its `ref`
 * and buttons (docs/protocol.md §5.3, `playground/action`).
 *
 * A session is a document the caller keeps: every call takes it and answers
 * the next. The server keeps it under the `ref` of the item that shows the
 * derivation, in memory; the buttons' `args` name the ref and the step. A
 * restart of the worker loses the sessions: a button then says so, and the
 * reader runs the output again.
 *
 * Each open goal is an item of its own, with one button per step that
 * deduxit says applies (`candidates`), and one to close the goal by its
 * search. The derivation's item has Undo.
 */
import type { Item } from "../../../packages/protocol/index.ts";
import { inferencesOf, treeOf } from "./derivation.ts";
import { KIND, text } from "./items.ts";
import {
  type Started,
  attempt,
  call,
  callText,
  deduxit,
  descriptionOf,
  Failure,
  SETTINGS,
} from "./wasm.ts";

/** A step a button takes, with its title. */
export interface Button {
  title: string;
  step: unknown;
}

/** What the suites differ in. */
export interface Adapter {
  suite: "ordinary" | "linear" | "rules";
  /** The suite's own drawing of the session as SVG. */
  drawing(session: string): string;
  /** An open goal's text. */
  goalText(view: View, goal: number): string;
  /** The steps that apply to a goal. */
  buttons(session: string, view: View, goal: number): Button[];
}

export interface View {
  finished: boolean;
  steps: number;
  goals: { goal: number }[];
  /** For each inference `i<n>` of the drawing, its goal. */
  inferences: number[];
  [key: string]: unknown;
}

interface Kept {
  adapter: Adapter;
  session: string;
  view: View;
  /** The goal items shown, so that a goal that closed is cleared. */
  shown: Set<number>;
}

const kept = new Map<string, Kept>();
let counter = 0;

export function releaseSessions(refs: string[]): void {
  for (const ref of refs) kept.delete(ref);
}

export function resetSessions(): void {
  kept.clear();
}

/** The most buttons an item may have (`playground/action` allows 64). */
const MOST = 60;

const goalId = (n: number) => `goal-${n}`;

function treeItem(ref: string, state: Kept): Item {
  const inferences = inferencesOf(
    descriptionOf(callText(() => state.adapter.drawing(state.session))),
  );
  const goals = state.view.inferences;
  const root = treeOf(inferences, (i) => {
    const goal = goals[i.number - 1];
    if (i.open) return `${i.text}    ← goal ${goal}`;
    return i.rule ? `${i.text}    ${i.rule}` : i.text;
  });
  const actions =
    state.view.steps > 0 ? [{ id: "undo", title: "Undo the last step", args: { ref } }] : [];
  return {
    kind: KIND.tree,
    data: root ?? { label: "(no derivation)" },
    id: "derivation",
    op: "replace",
    ref,
    ...(actions.length > 0 ? { actions } : {}),
  };
}

/** The items for a session's current state, clearing the goals that closed. */
function itemsOf(ref: string, state: Kept): Item[] {
  const items: Item[] = [treeItem(ref, state)];
  const open = new Set(state.view.goals.map((g) => g.goal));
  for (const goal of state.shown)
    if (!open.has(goal)) items.push({ kind: KIND.text, data: "", id: goalId(goal), op: "clear" });
  for (const { goal } of state.view.goals) {
    const buttons = state.adapter.buttons(state.session, state.view, goal).slice(0, MOST - 1);
    items.push({
      kind: KIND.text,
      data: `goal ${goal}: ${state.adapter.goalText(state.view, goal)}`,
      id: goalId(goal),
      op: "replace",
      actions: [
        { id: "close", title: "Close this goal by search", args: { ref, goal } },
        ...buttons.map((b) => ({
          id: "apply",
          title: b.title,
          args: { ref, goal, step: b.step },
        })),
      ],
    });
  }
  state.shown = open;
  items.push(
    text(
      state.view.finished
        ? `finished in ${state.view.steps} step${state.view.steps === 1 ? "" : "s"}`
        : `${state.view.goals.length} open goal${state.view.goals.length === 1 ? "" : "s"}, ${state.view.steps} step${state.view.steps === 1 ? "" : "s"} taken`,
      "status",
    ),
  );
  return items;
}

/** Starts a session of a statement and shows it. */
export function startSession(
  adapter: Adapter,
  statement: string,
  parameter: string,
): { ref: string; items: Item[] } {
  const started = call<Started<View>>(() =>
    deduxit.start(adapter.suite, statement, parameter, SETTINGS),
  );
  const ref = `session-${++counter}`;
  const state: Kept = {
    adapter,
    session: JSON.stringify(started.session),
    view: started.view,
    shown: new Set(),
  };
  kept.set(ref, state);
  return { ref, items: itemsOf(ref, state) };
}

interface Args {
  ref: string;
  goal?: number;
  step?: unknown;
}

const argsOf = (value: unknown): Args | undefined => {
  if (typeof value !== "object" || value === null) return undefined;
  const { ref, goal, step } = value as Record<string, unknown>;
  if (typeof ref !== "string") return undefined;
  return {
    ref,
    ...(typeof goal === "number" ? { goal } : {}),
    ...(step === undefined ? {} : { step }),
  };
};

/** A button: undo, a step, or the search. */
export function act(action: string, value: unknown): { status: "ok" | "error"; items: Item[] } {
  const args = argsOf(value);
  const state = args ? kept.get(args.ref) : undefined;
  if (!args || !state)
    return {
      status: "error",
      items: [text("this session is gone: run the output again", "status")],
    };
  const { adapter } = state;
  const settings = SETTINGS;
  const result = attempt(() => {
    const next = (answer: string) => {
      const started = JSON.parse(answer) as Started<View>;
      state.session = JSON.stringify(started.session);
      state.view = started.view;
    };
    if (action === "undo") next(deduxit.undo(adapter.suite, state.session, settings));
    else if (action === "close" && args.goal !== undefined)
      next(deduxit.close(adapter.suite, state.session, args.goal, settings));
    else if (action === "apply" && args.goal !== undefined)
      next(
        deduxit.apply(adapter.suite, state.session, args.goal, JSON.stringify(args.step), settings),
      );
    else throw new Failure("action", "invalid", `unknown action ${action}`, {});
    return itemsOf(args.ref, state);
  });
  if (result instanceof Failure)
    return { status: "error", items: [text(`error: ${result.message}`, "status")] };
  return { status: "ok", items: result };
}
