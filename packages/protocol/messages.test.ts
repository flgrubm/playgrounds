// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, test } from "vitest";
import {
  type Catalogue,
  checkCatalogue,
  english,
  messageKeys,
  placeholdersOf,
  pluralKeys,
} from "./messages.ts";

describe("the English catalogue", () => {
  test("has about eighty keys or fewer, each a non-empty text", () => {
    expect(messageKeys.length).toBeGreaterThan(40);
    expect(messageKeys.length).toBeLessThanOrEqual(90);
    for (const key of messageKeys) expect(english[key].length).toBeGreaterThan(0);
  });

  test("holds no markup", () => {
    for (const key of messageKeys) expect(english[key]).not.toMatch(/[<>]/);
  });

  test("has an _one and an _other for every plural family", () => {
    expect(pluralKeys.length).toBeGreaterThan(0);
    for (const family of pluralKeys) {
      expect(english).toHaveProperty(`${family}_one`);
      expect(english).toHaveProperty(`${family}_other`);
      expect(placeholdersOf(english[`${family}_other` as "graphLabel_other"])).toContain("count");
    }
  });

  test("is a sound, complete catalogue itself", () => {
    expect(checkCatalogue({ $lang: "en", ...english }, { complete: true })).toEqual([]);
  });
});

describe("placeholdersOf", () => {
  test("lists each name once, sorted", () => {
    expect(placeholdersOf("{b} and {a} and {b}")).toEqual(["a", "b"]);
    expect(placeholdersOf("no names, { not one }, {1x}")).toEqual([]);
  });
});

describe("checkCatalogue", () => {
  const ok: Catalogue = { $lang: "de", run: "Ausführen", runSized: "Ausführen ({size}, {name})" };

  test("accepts a partial catalogue whose placeholders match", () => {
    expect(checkCatalogue(ok)).toEqual([]);
  });

  test("names a missing key only when asked to", () => {
    expect(checkCatalogue(ok, { complete: true }).length).toBe(messageKeys.length - 2);
    expect(checkCatalogue(ok, { complete: true })).toContain("stop: missing");
  });

  test("refuses an unknown key, a non-string and a missing language", () => {
    const bad = { run: 1, nope: "x" } as unknown as Catalogue;
    expect(checkCatalogue(bad)).toEqual([
      "$lang is missing",
      "run: not a string",
      "nope: no such key",
    ]);
  });

  test("refuses placeholders that differ from English's", () => {
    expect(checkCatalogue({ $lang: "de", runSized: "Ausführen ({name})" })[0]).toMatch(
      /runSized: placeholders \{name\} differ/,
    );
    expect(checkCatalogue({ $lang: "de", running: "Läuft {x}" })).toHaveLength(1);
  });

  test("takes the extra plural categories, and {count} is free in a plural", () => {
    expect(
      checkCatalogue({
        $lang: "ar",
        graphLabel_zero: "لا عقد",
        graphLabel_one: "عقدة",
        graphLabel_other: "{count} عقدة",
      } as Catalogue),
    ).toEqual([]);
  });

  test("asks a plural family for its other", () => {
    expect(checkCatalogue({ $lang: "de", graphLabel_one: "Ein Knoten" })).toEqual([
      "graphLabel_other: a plural family needs its other",
    ]);
  });

  test("refuses a category the language family does not have", () => {
    expect(checkCatalogue({ $lang: "de", run_few: "x" } as unknown as Catalogue)).toEqual([
      "run_few: no such key",
    ]);
  });
});
