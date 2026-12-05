import { describe, expect, it } from "vitest";
import { type Fragment, parseFragment, renderNotes } from "./release-notes.ts";

const fragment = (slug: string, audience: string, kind: string, text: string) =>
  parseFragment(slug, `---\naudience: ${audience}\nkind: ${kind}\n---\n${text}\n`);

describe("parseFragment", () => {
  it("reads the front matter and the text", () => {
    expect(fragment("a", "sites", "fix", "Fixed.")).toEqual({
      slug: "a",
      audience: "sites",
      kind: "fix",
      text: "Fixed.",
    });
  });

  it("refuses a missing or unknown field, and an empty text", () => {
    expect(() => parseFragment("a", "text only")).toThrow("front matter");
    expect(() => fragment("a", "everyone", "fix", "x")).toThrow("audience");
    expect(() => fragment("a", "sites", "chore", "x")).toThrow("kind");
    expect(() => parseFragment("a", "---\naudience: sites\nkind: fix\n---\n\n")).toThrow("no text");
  });
});

describe("renderNotes", () => {
  it("groups by audience, with breaking changes first and linked", () => {
    const fragments: Fragment[] = [
      fragment("z", "sites", "fix", "A fix."),
      fragment("y", "sites", "breaking", "A removal."),
      fragment("x", "operators", "feature", "A limit."),
    ];
    const notes = renderNotes("1.0.0-rc.1", fragments);
    expect(notes.startsWith("## 1.0.0-rc.1\n")).toBe(true);
    expect(notes.indexOf("### Sites")).toBeLessThan(notes.indexOf("### Operators"));
    expect(notes.indexOf("A removal.")).toBeLessThan(notes.indexOf("A fix."));
    expect(notes).toContain("- A removal. ([migrating](docs/migrating.md))");
    expect(notes).not.toContain("Language packages");
  });

  it("says so when there is nothing", () => {
    expect(renderNotes("1.0.0", [])).toContain("No changes");
  });
});
