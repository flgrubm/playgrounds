/**
 * Data for editors (docs/plan.md D87): `html-custom-data.json`, which VS Code
 * reads to complete and explain the elements' tags and attributes in HTML,
 * and `web-types.json`, which JetBrains IDEs read for the same. The Custom
 * Elements Manifest (`custom-elements.json`) is `api.ts`'s own.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { API } from "../../element/api.ts";

const version = (): string => {
  const pkg = JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "..", "..", "package.json"), "utf8"),
  ) as { playgrounds: { version: string } };
  return pkg.playgrounds.version;
};

const markdown = (value: string) => ({ kind: "markdown", value });

/** The values of an attribute that a list of words documents, for completion. */
const VALUES: Record<string, Record<string, string[]>> = {
  "code-playground": {
    keymap: ["vim"],
    start: ["edit", "focus"],
    storage: ["none", "local", "session", "indexeddb"],
    chrome: ["none"],
    live: ["shown", "all", "none"],
    tabs: ["all", "none"],
  },
  "code-playground-output": { chrome: ["full", "none"] },
  "code-playground-items": { chrome: ["full", "none"] },
};

const attributesOf = (tag: string) =>
  (API.find((e) => e.tag === tag)?.attributes ?? []).filter(
    (a) => !a.description.startsWith("Deprecated"),
  );

/** `html-custom-data.json`, VS Code's custom data format 1.1. */
export function htmlCustomData(): string {
  return `${JSON.stringify(
    {
      version: 1.1,
      tags: API.map((e) => ({
        name: e.tag,
        description: markdown(e.summary),
        attributes: attributesOf(e.tag).map((a) => {
          const values = VALUES[e.tag]?.[a.name];
          return {
            name: a.name,
            description: markdown(a.description),
            ...(values ? { values: values.map((name) => ({ name })) } : {}),
          };
        }),
      })),
    },
    null,
    2,
  )}\n`;
}

/** `web-types.json`, JetBrains' web-types format. */
export function webTypes(): string {
  return `${JSON.stringify(
    {
      $schema: "https://json.schemastore.org/web-types",
      name: "code-playgrounds",
      version: version(),
      "description-markup": "markdown",
      contributions: {
        html: {
          elements: API.map((e) => ({
            name: e.tag,
            description: e.summary,
            attributes: attributesOf(e.tag).map((a) => ({
              name: a.name,
              description: a.description,
              value:
                a.type === "boolean"
                  ? { kind: "no-value" }
                  : { kind: "plain", type: a.type === "number" ? "number" : "string" },
            })),
            js: {
              properties: e.properties.map((p) => ({
                name: p.name,
                description: p.description,
                type: p.type,
              })),
              events: e.events.map((v) => ({ name: v.name, description: v.description })),
            },
          })),
        },
      },
    },
    null,
    2,
  )}\n`;
}
