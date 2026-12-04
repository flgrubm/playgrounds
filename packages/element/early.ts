/**
 * What a shell knows before its chunk is there (docs/plan.md D69): the code and
 * the templates from the element's children, and the empty answers.
 */
import { dedent } from "../core/dedent.ts";
import type { OutputSnapshot } from "../protocol/index.ts";

/** An example a page offers in the toolbar's menu. */
export interface ExampleItem {
  id: string;
  label: string;
  code: string;
}

/** The text of the first `<template data-role>` child, dedented; undefined if there is none or it is empty. */
export function templateText(host: Element, role: string): string | undefined {
  const template = host.querySelector(`:scope > template[data-${role}]`);
  if (!(template instanceof HTMLTemplateElement)) return undefined;
  return dedent(template.content.textContent ?? "") || undefined;
}

/** The `<template data-example data-label="…">` children, as a menu's entries. */
export function exampleTemplates(host: Element): ExampleItem[] {
  const found: ExampleItem[] = [];
  for (const template of host.querySelectorAll(":scope > template[data-example]")) {
    if (!(template instanceof HTMLTemplateElement)) continue;
    found.push({
      id: template.dataset["id"] ?? `t${found.length}`,
      label: template.dataset["label"] ?? `Example ${found.length + 1}`,
      code: dedent(template.content.textContent ?? ""),
    });
  }
  return found;
}

/** The code the element's text gives. */
export function codeOf(host: Element): string {
  return dedent(host.textContent ?? "");
}

/** `state` before there is a model. */
export function initialState() {
  return {
    package: "loading",
    editor: "none",
    engine: "idle",
    server: "off",
    running: [],
    stale: [],
  } as const;
}

/** An output that has shown nothing. */
export function idleSnapshot(output: string): OutputSnapshot {
  return { snapshot: 1, output, language: "", items: [], status: "idle" };
}
