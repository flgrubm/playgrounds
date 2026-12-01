/**
 * What the toplevel's phrases become on the protocol (docs/protocol.md §5):
 * the items of `run`, the verdicts of `check`, and the diagnostics of both.
 * The toplevel itself (toplevel.ml) reports each phrase as a plain object;
 * this turns the reports into items, with LSP positions.
 */
import type { Item, Range } from "../../packages/protocol/index.ts";

/** A phrase as toplevel.ml reports it. Lines count from 1, columns from 0 in UTF-8 bytes. */
export interface PhraseReport {
  part: "setup" | "code" | "tests";
  printed: string;
  stdout: string;
  stderr: string;
  /** Some output was cut, for being too long. */
  cut: boolean;
  /** It compiled and ran without an exception. */
  ok: boolean;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  diagnostics: {
    kind: "error" | "warning" | "alert";
    message: string;
    line?: number;
    column?: number;
    endLine?: number;
    endColumn?: number;
  }[];
}

export interface Verdict {
  name: string;
  passed: boolean;
  detail: string;
}

/** The toplevel the worker loaded (toplevel.ml's `playgroundOcaml`). */
export interface Toplevel {
  run(
    setup: string,
    code: string,
    tests: string | null,
    onPhrase: (phrase: PhraseReport) => void,
    options: { structure: boolean },
  ): { verdicts: Verdict[] | null };
}

export interface LspDiagnostic {
  range: Range;
  severity: 1 | 2 | 3 | 4;
  source: string;
  message: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The LSP position (UTF-16 units) of a compiler position (line from 1, column in UTF-8 bytes). */
export function lspPosition(
  lines: readonly string[],
  line: number,
  column: number,
): { line: number; character: number } {
  const index = Math.min(Math.max(line - 1, 0), Math.max(lines.length - 1, 0));
  const text = lines[index] ?? "";
  const bytes = encoder.encode(text);
  return {
    line: index,
    character: decoder.decode(bytes.subarray(0, Math.max(column, 0))).length,
  };
}

export function lspRange(
  lines: readonly string[],
  at: { line: number; column: number; endLine: number; endColumn: number },
): Range {
  return {
    start: lspPosition(lines, at.line, at.column),
    end: lspPosition(lines, at.endLine, at.endColumn),
  };
}

const WHOLE: Range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

/** What went wrong in a phrase, in the toplevel's words, or undefined. */
export function problem(phrase: PhraseReport): string | undefined {
  const error = phrase.diagnostics.find((d) => d.kind === "error");
  if (error) return error.message;
  if (!phrase.ok) return phrase.printed.trim() || "the phrase failed";
  return undefined;
}

export interface Executed {
  status: "ok" | "error";
  /** Printed answers and output, in order (`run` only). */
  items: Item[];
  diagnostics: LspDiagnostic[];
  verdicts: Verdict[] | null;
}

/**
 * Runs `text` after the context's `prelude` and `setup` files, in a fresh
 * environment, and (for a check) the `tests` files after it. `onItems` gets
 * each phrase's items as it ends. `language` names the grammar of the
 * printed answers and the source of the diagnostics. With `structure`, each
 * part runs as the structures of a compiled file, not phrase by phrase.
 */
export function execute(
  toplevel: Toplevel,
  text: string,
  context: readonly { name: string; text: string; role: "prelude" | "setup" | "tests" }[],
  mode: "run" | "check",
  onItems: (items: Item[]) => void,
  language = "ocaml",
  structure = false,
): Executed {
  const lines = text.split("\n");
  const setup = context
    .filter((c) => c.role !== "tests")
    .map((c) => c.text)
    .join("\n");
  const tests = context
    .filter((c) => c.role === "tests")
    .map((c) => c.text)
    .join("\n");
  const all: Item[] = [];
  const diagnostics: LspDiagnostic[] = [];
  let failed = false;

  const { verdicts } = toplevel.run(
    setup,
    text,
    mode === "check" ? tests : null,
    (phrase) => {
      if (phrase.part === "tests") return;
      if (phrase.part === "setup") {
        const why = problem(phrase);
        if (why !== undefined) {
          failed = true;
          diagnostics.push({
            range: WHOLE,
            severity: 1,
            source: language,
            message: `In the prelude or setup: ${why}`,
          });
        }
        return;
      }
      const range = lspRange(lines, phrase);
      for (const d of phrase.diagnostics) {
        diagnostics.push({
          range: d.line === undefined ? range : lspRange(lines, d as Required<typeof d>),
          severity: d.kind === "error" ? 1 : 2,
          source: language,
          message: d.message,
        });
      }
      if (!phrase.ok) {
        failed = true;
        if (!phrase.diagnostics.some((d) => d.kind === "error"))
          diagnostics.push({
            range,
            severity: 1,
            source: language,
            message: phrase.printed.trim() || "the phrase failed",
          });
      }
      if (mode !== "run") return;
      const items: Item[] = [];
      if (phrase.stdout)
        items.push({ kind: "text/x-ansi", data: { stream: "stdout", text: phrase.stdout } });
      if (phrase.stderr)
        items.push({ kind: "text/x-ansi", data: { stream: "stderr", text: phrase.stderr } });
      if (phrase.cut)
        items.push({
          kind: "text/x-ansi",
          data: { stream: "stderr", text: "(some output was cut: it was too long)\n" },
        });
      const answer = phrase.printed.replace(/\n+$/, "");
      if (answer)
        items.push({
          kind: "application/vnd.playground.code+json",
          data: { language, text: answer },
          source: range,
        });
      if (items.length > 0) {
        all.push(...items);
        onItems(items);
      }
    },
    { structure },
  );
  return { status: failed ? "error" : "ok", items: all, diagnostics, verdicts };
}
