// SPDX-License-Identifier: MIT OR Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { jsonSchemas, serialise } from "./json-schemas.ts";

const dir = join(import.meta.dirname, "..", "..", "schemas");

describe("schemas/", () => {
  it.each(Object.entries(jsonSchemas()))(
    "%s is current (node packages/protocol/write-schemas.ts)",
    (name, schema) => {
      expect(readFileSync(join(dir, name), "utf8")).toBe(serialise(schema));
    },
  );
});
