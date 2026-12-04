/**
 * The three elements as shells, defined by `define.ts` and exported by
 * `index.ts` without being defined (docs/plan.md D69). Each loads its
 * implementation chunk with its first instance.
 */
import { codeOf, exampleTemplates, idleSnapshot, initialState, templateText } from "./early.ts";
import { makeShell } from "./shell.ts";

const none = () => undefined;
const empty = () => [];

export const CodePlayground = makeShell({
  tag: "code-playground",
  attributes: [
    "language",
    "base",
    "scope",
    "chrome",
    "tabs",
    "live",
    "toolbar",
    "readonly",
    "keymap",
    "start",
    "label",
    "disable",
    "share",
    "storage",
    "storage-key",
    "run-timeout",
    "precompute",
    "outputs",
  ],
  reflected: [
    { name: "language", attribute: "language" },
    { name: "base", attribute: "base" },
    { name: "scope", attribute: "scope" },
    { name: "chrome", attribute: "chrome" },
    { name: "tabs", attribute: "tabs" },
    { name: "toolbar", attribute: "toolbar" },
    { name: "readOnly", attribute: "readonly", boolean: true },
    { name: "keymap", attribute: "keymap" },
    { name: "start", attribute: "start" },
    { name: "label", attribute: "label" },
    { name: "disable", attribute: "disable" },
    { name: "share", attribute: "share" },
    { name: "storageKey", attribute: "storage-key" },
    { name: "runTimeout", attribute: "run-timeout" },
    { name: "precompute", attribute: "precompute", boolean: true },
  ],
  early: {
    code: codeOf,
    setup: (host) => templateText(host, "setup"),
    prelude: (host) => templateText(host, "prelude"),
    tests: (host) => templateText(host, "tests"),
    examples: exampleTemplates,
    live: (host) => host.getAttribute("live") ?? "shown",
    storage: (host) => host.getAttribute("storage") ?? "none",
    playground: none,
    state: initialState,
    outputs: empty,
    diagnostics: empty,
    selection: none,
    marked: empty,
    linked: empty,
  },
  writable: ["code", "setup", "prelude", "tests", "examples", "live", "storage"],
  lazy: ["ready"],
  waits: [
    "run",
    "act",
    "activate",
    "insertText",
    "hover",
    "inlayHints",
    "reset",
    "shareLink",
    "flush",
    "clearStored",
    "openKey",
    "packageExamples",
  ],
  queued: ["mark", "link", "seed", "stop", "cancel", "applyChanges", "focus"],
  answers: {
    output: (_host, [id]) => idleSnapshot(String(id)),
    isLive: () => false,
    isStale: () => false,
    tokens: empty,
    progressOf: () => ({}),
  },
  load: () => import("./code-playground.tsx").then((m) => m.create),
});

export const CodePlaygroundOutput = makeShell({
  tag: "code-playground-output",
  attributes: ["for", "output", "controls", "chrome"],
  reflected: [
    { name: "htmlFor", attribute: "for" },
    { name: "output", attribute: "output" },
    { name: "controls", attribute: "controls", boolean: true },
    { name: "chrome", attribute: "chrome" },
  ],
  early: {
    playground: none,
    snapshot: (host) => idleSnapshot(host.getAttribute("output") ?? ""),
  },
  writable: ["playground"],
  waits: [],
  queued: [],
  answers: {},
  load: () => import("./output.tsx").then((m) => m.create),
});

export const CodePlaygroundItems = makeShell({
  tag: "code-playground-items",
  attributes: ["for", "output", "chrome", "readonly", "language", "base"],
  reflected: [
    { name: "htmlFor", attribute: "for" },
    { name: "output", attribute: "output" },
    { name: "chrome", attribute: "chrome" },
    { name: "readOnly", attribute: "readonly", boolean: true },
    { name: "language", attribute: "language" },
    { name: "base", attribute: "base" },
  ],
  early: {
    playground: none,
    snapshot: none,
    items: empty,
  },
  writable: ["playground", "snapshot", "items"],
  waits: [],
  queued: [],
  answers: {},
  load: () => import("./items.tsx").then((m) => m.create),
});
