/**
 * What both workers do with a program's forms beyond reading them: which
 * names it defines, and how to make an interpreter know its macros and
 * imports without running anything else of it (`prepare`).
 */
import type { Chibi } from "./chibi.ts";
import type { Atom, Datum, List, Span } from "./reader.ts";

/** The head symbol of a form such as `(define ...)`, if it has one. */
export function headOf(form: Datum): string | undefined {
  if (form.type !== "list" || form.open !== "(") return undefined;
  const [head] = form.items;
  return head?.type === "atom" ? head.text : undefined;
}

/** Forms with no effect beyond binding a macro, a record type or a library: safe to evaluate to learn their names. */
const DECLARATIONS = new Set(["import", "define-syntax", "define-record-type"]);

export const isDeclaration = (form: Datum): boolean => DECLARATIONS.has(headOf(form) ?? "");

function formals(datum: Datum | undefined, into: Atom[]): void {
  if (datum === undefined) return;
  if (datum.type === "atom") into.push(datum);
  else if (datum.type === "list") for (const item of datum.items) formals(item, into);
}

/** A name a top-level form binds, and for a procedure the pattern that defines it, `(name . formals)`. */
export interface Definition {
  atom: Atom;
  pattern?: List;
}

/** What a top-level form binds with `define` or `define-values`, `begin` included. */
export function definitions(form: Datum): Definition[] {
  const found: Definition[] = [];
  const visit = (f: Datum) => {
    const head = headOf(f);
    const items = (f as List).items;
    if (head === "begin") {
      for (const item of items.slice(1)) visit(item);
    } else if (head === "define") {
      // (define name ...), (define (name . formals) ...), (define ((name a) b) ...)
      const pattern = items[1]?.type === "list" ? items[1] : undefined;
      let target = items[1];
      while (target?.type === "list") target = target.items[0];
      if (target?.type === "atom") found.push({ atom: target, ...(pattern ? { pattern } : {}) });
    } else if (head === "define-values") {
      const atoms: Atom[] = [];
      formals(items[1], atoms);
      for (const atom of atoms) if (atom.text !== ".") found.push({ atom });
    }
  };
  visit(form);
  return found;
}

/** What an interpreter was told about a program, form by form. */
export interface Prepared {
  /** For each form that failed, the interpreter's message. */
  errors: Map<Datum, string>;
  /** For each other form that is not a declaration, the global names it uses that nothing defines. */
  unbound: Map<Datum, string[]>;
}

/**
 * Makes `chibi` a fresh program environment that knows `forms`: every
 * definition is declared as a placeholder (so that a use before the
 * definition is not unbound), then each declaration (import, macro, record
 * type) is evaluated, and each other form is expanded and analysed, not run.
 * A form that is not closed is skipped.
 */
export function prepare(
  chibi: Chibi,
  text: string,
  forms: readonly Datum[],
  upTo: (form: Datum) => boolean = () => true,
): Prepared {
  const errors = new Map<Datum, string>();
  const unbound = new Map<Datum, string[]>();
  chibi.call("r");
  const names = new Set<string>();
  for (const form of forms) for (const { atom } of definitions(form)) names.add(atom.text);
  chibi.call("d", [...names].join("\n"));
  for (const form of forms) {
    if (!upTo(form)) break;
    if (form.type === "list" && !form.closed) continue;
    const source = text.slice(form.start, form.end);
    if (isDeclaration(form)) {
      const answer = chibi.call("s", source);
      if (answer.error !== undefined) errors.set(form, answer.error);
    } else {
      const answer = chibi.call("a", source);
      if (answer.error !== undefined) errors.set(form, answer.error);
      else if (answer.unbound?.length) unbound.set(form, answer.unbound);
    }
  }
  return { errors, unbound };
}

export const contains = (span: Span, offset: number): boolean =>
  span.start <= offset && offset <= span.end;
