// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Writes the protocol's JSON Schema documents to `schemas/` at the
 * repository's root: `node packages/protocol/write-schemas.ts`, after a
 * change to the protocol's schemas (the unit test says when).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { jsonSchemas, serialise } from "./json-schemas.ts";

const dir = join(import.meta.dirname, "..", "..", "schemas");
mkdirSync(dir, { recursive: true });
for (const [name, schema] of Object.entries(jsonSchemas())) {
  writeFileSync(join(dir, name), serialise(schema));
  console.log(`schemas/${name}`);
}
