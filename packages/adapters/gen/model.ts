/**
 * What every generator reads (docs/plan.md D87): `packages/element/api.ts`
 * (the documented names, types and texts) and `specs.ts` (which properties a
 * page may set), arranged for a framework wrapper: the attributes, the
 * properties that need a script, the ones that are children, the events.
 */
import { API, type ElementApi, type Member } from "../../element/api.ts";
import { codePlayground, codePlaygroundItems, codePlaygroundOutput } from "../../element/specs.ts";

/** A name of the API's documented types, the type it is, and where it comes from (a package specifier, or a path from `packages/element/generated/`; none: printed in `elements.ts` itself). */
const TYPES: Record<string, { name: string; from?: string }> = {
  // The model's type; `Playground` is also the name of the wrappers' component.
  Playground: { name: "PlaygroundModel", from: "code-playgrounds/core" },
  PlaygroundState: { name: "PlaygroundState", from: "code-playgrounds/core" },
  Diagnostic: { name: "Diagnostic", from: "code-playgrounds/core" },
  Hover: { name: "Hover", from: "code-playgrounds/core" },
  InlayHint: { name: "InlayHint", from: "code-playgrounds/core" },
  Live: { name: "Live", from: "code-playgrounds/core" },
  StorageOption: { name: "StorageOption", from: "code-playgrounds/core" },
  RunOptions: { name: "RunOptions", from: "code-playgrounds/core" },
  PlaygroundEventMap: { name: "PlaygroundEventMap", from: "code-playgrounds/core" },
  Token: { name: "Token", from: "code-playgrounds/core" },
  MessageOverrides: { name: "MessageOverrides", from: "code-playgrounds/i18n" },
  RunInfo: { name: "RunInfo", from: "../../protocol/index.ts" },
  Item: { name: "Item", from: "../../protocol/index.ts" },
  Range: { name: "CodeRange", from: "../../protocol/index.ts" },
  RangeInput: { name: "RangeInput", from: "../../protocol/index.ts" },
  CodeRange: { name: "CodeRange", from: "../../protocol/index.ts" },
  RunSnapshot: { name: "OutputSnapshot", from: "../../protocol/index.ts" },
  OutputInfo: { name: "OutputDecl", from: "../../protocol/index.ts" },
  Change: { name: "TextChange" },
  Example: { name: "ExampleItem" },
  Progress: { name: "{ step?: string; since?: number }" },
};

/** Names of the platform's own types, which need no import. */
const BUILTIN = new Set(["Promise", "Element", "FocusOptions", "Array", "Record", "Partial"]);

export interface Imports {
  /** module to type names */
  readonly map: Map<string, Set<string>>;
}

export const newImports = (): Imports => ({ map: new Map() });

/** A documented type as TypeScript, with the imports it needs; a name this does not know is `unknown`. */
export function tsType(doc: string, imports: Imports): string {
  if (doc === "") return "unknown";
  return doc.replace(/\b[A-Z][A-Za-z]*\b/g, (word) => {
    if (BUILTIN.has(word)) return word;
    const known = TYPES[word];
    if (!known) return "unknown";
    if (known.from) {
      const names = imports.map.get(known.from) ?? new Set<string>();
      names.add(known.name);
      imports.map.set(known.from, names);
    }
    return known.name;
  });
}

/** `import type { … } from "…"` lines in a fixed order; `prefix` turns a path from `packages/element/` into the file's own. */
export function importLines(imports: Imports, prefix: (path: string) => string): string {
  return [...imports.map]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([from, names]) => {
      const list = [...names]
        .sort()
        .map((n) => (n === "PlaygroundModel" ? `Playground as ${n}` : n));
      return `import type { ${list.join(", ")} } from "${prefix(from)}";`;
    })
    .join("\n");
}

const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const pascal = (name: string) => camel(name).replace(/^[a-z]/, (c) => c.toUpperCase());

/** An attribute a wrapper renders. */
export interface AttributeProp {
  /** The prop's name: camelCase (`storageKey`); `readOnly` for `readonly`, `htmlFor` for `for`. */
  prop: string;
  attribute: string;
  type: "string" | "boolean" | "number";
  description: string;
}

/** A property a wrapper sets in a layout effect: a value that is not text. */
export interface PropertyProp {
  prop: string;
  /** TypeScript type; its imports are in the model's `imports`. */
  type: string;
  description: string;
}

export interface EventProp {
  /** The DOM event: `playground-change`. */
  event: string;
  /** The prop: `onCodeChange`. */
  prop: string;
  /** The event's `detail` as TypeScript. */
  detail: string;
  description: string;
}

/** A child `<template>` that carries a property's text. */
export interface TemplateProp {
  prop: string;
  /** `text`: a string; `examples`: a list of `{ id, label, code }`. */
  kind: "text" | "examples";
  /** The `data-` attribute of the template. */
  role: string;
  description: string;
}

export interface ElementModel {
  tag: string;
  className: string;
  /** The component: `Playground`. */
  component: string;
  /** The element's interface: `CodePlaygroundElement`. */
  element: string;
  summary: string;
  attributes: AttributeProp[];
  properties: PropertyProp[];
  templates: TemplateProp[];
  events: EventProp[];
  /** Every member of the element's interface, as TypeScript. */
  members: {
    name: string;
    type: string;
    readonly: boolean;
    method: boolean;
    description: string;
  }[];
  parts: Member[];
  states: Member[];
  imports: Imports;
}

const SPECS = {
  "code-playground": codePlayground,
  "code-playground-output": codePlaygroundOutput,
  "code-playground-items": codePlaygroundItems,
} as const;

const COMPONENT: Record<string, string> = {
  "code-playground": "Playground",
  "code-playground-output": "PlaygroundOutput",
  "code-playground-items": "PlaygroundItems",
};

/** Properties that are text a `<template>` child holds, and `examples`. */
const TEMPLATES: Record<string, { kind: "text" | "examples"; role: string }> = {
  setup: { kind: "text", role: "setup" },
  prelude: { kind: "text", role: "prelude" },
  tests: { kind: "text", role: "tests" },
  examples: { kind: "examples", role: "example" },
};

/** `detail` of each event, over the model's `PlaygroundEventMap`. */
const DETAIL: Record<string, string> = {
  "playground-change": 'PlaygroundEventMap["playground-change"]["detail"]',
  "playground-state": 'PlaygroundEventMap["playground-state"]["detail"]',
  "playground-items": 'PlaygroundEventMap["playground-items"]["detail"]',
  "playground-diagnostics": 'PlaygroundEventMap["playground-diagnostics"]["detail"]',
  "playground-link": 'PlaygroundEventMap["playground-link"]["detail"]',
  "playground-bind": "{ playground: Playground | Element | null }",
  "playground-render": "{ width: number; height: number }",
};

/** An event whose prop is not `on` plus its name: `onChange` is the input event's. */
const HANDLER: Record<string, string> = { "playground-change": "onCodeChange" };

const attributeProp = (name: string): string =>
  name === "readonly" ? "readOnly" : name === "for" ? "htmlFor" : camel(name);

function build(api: ElementApi): ElementModel {
  const spec = SPECS[api.tag as keyof typeof SPECS];
  const imports = newImports();
  const attributes: AttributeProp[] = api.attributes
    .filter((a) => !a.description.startsWith("Deprecated"))
    .map((a) => ({
      prop: attributeProp(a.name),
      attribute: a.name,
      type: a.type === "boolean" ? "boolean" : a.type === "number" ? "number" : "string",
      description: a.description,
    }));
  const attributeNames = new Set(attributes.map((a) => a.prop));
  const writable = new Set(spec.writable);
  const templates: TemplateProp[] = [];
  const properties: PropertyProp[] = [];
  for (const p of api.properties) {
    if (!writable.has(p.name) || attributeNames.has(p.name)) continue;
    const template = TEMPLATES[p.name];
    if (template) {
      templates.push({ prop: p.name, ...template, description: p.description });
      continue;
    }
    if (p.name === "code") continue;
    properties.push({ prop: p.name, type: tsType(p.type, imports), description: p.description });
  }
  const events: EventProp[] = api.events.map((e) => ({
    event: e.name,
    prop: HANDLER[e.name] ?? `on${pascal(e.name.replace(/^playground-/, ""))}`,
    detail: tsType(DETAIL[e.name] ?? "unknown", imports),
    description: e.description,
  }));
  const members = [
    ...api.properties.map((p) => ({
      name: p.name,
      type: tsType(p.type, imports),
      readonly: !writable.has(p.name) && !spec.reflected.some((r) => r.name === p.name),
      method: false,
      description: p.description,
    })),
    ...api.methods.map((p) => ({
      name: p.name,
      type: tsType(p.type, imports),
      readonly: true,
      method: true,
      description: p.description,
    })),
  ];
  // A member listed twice (the API lists a few properties of the attributes' names): the first stays.
  const seen = new Set<string>();
  const unique = members.filter((m) => !seen.has(m.name) && seen.add(m.name));
  return {
    tag: api.tag,
    className: api.className,
    component: COMPONENT[api.tag] ?? pascal(api.tag),
    element: `${api.className}Element`,
    summary: api.summary,
    attributes,
    properties,
    templates,
    events,
    members: unique,
    parts: api.parts,
    states: api.states,
    imports,
  };
}

/** The three elements, arranged for the generators. */
export const elements = (): ElementModel[] => API.map(build);

/** Whether the element has the program as `code`. */
export const hasCode = (e: ElementModel): boolean => e.members.some((m) => m.name === "code");

/** A doc text on one line, safe inside a block comment. */
export const oneLine = (text: string): string =>
  text.replaceAll("*/", "*\\/").replace(/\s+/g, " ").trim();

/** The imports of every element together, and the names they bring. */
export function allImports(all: ElementModel[]): { imports: Imports; names: string[] } {
  const imports = newImports();
  // The hooks read the model's snapshot.
  imports.map.set("code-playgrounds/core", new Set(["PlaygroundSnapshot"]));
  for (const e of all)
    for (const [from, names] of e.imports.map) {
      const have = imports.map.get(from) ?? new Set<string>();
      for (const n of names) have.add(n);
      imports.map.set(from, have);
    }
  // `ExampleItem` and `TextChange` are printed in `elements.ts` itself.
  const names = [...imports.map.values()]
    .flatMap((s) => [...s])
    .concat(["ExampleItem", "TextChange"]);
  return { imports, names: [...new Set(names)].sort() };
}
