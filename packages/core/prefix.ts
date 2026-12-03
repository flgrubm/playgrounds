/**
 * A playground's prefix (docs/plan.md D49): text before the reader's code
 * in the document the language package sees, so that its editor features
 * know what the prefix defines. The setup is never shown; the prelude is
 * folded, and shown on request. Neither is the reader's: the editor keeps
 * them read-only, and the code a page reads, stores or shares excludes them.
 *
 *   document = setup + "\n" + prelude + "\n" + code   (each part only if given)
 *
 * The build-time step (packages/build/precompute.ts) composes the document
 * the same way, so its outputs match a reader's run.
 */

export interface Prefix {
  /** Before the prelude, never shown. */
  setup?: string;
  /** Before the code, folded; the reader may unfold it. */
  prelude?: string;
}

export interface PrefixLayout {
  /** The prefix's text: each part and a line break after it. */
  text: string;
  /** Where the setup ends and the prelude starts (0 without a setup). */
  setupEnd: number;
  /** Where the code starts (the prefix's length). */
  end: number;
  /** Lines the setup takes. */
  setupLines: number;
  /** Lines the prelude takes. */
  preludeLines: number;
}

const lines = (text: string) => text.split("\n").length;

/** The prefix's text and where its parts end. An empty part is left out. */
export function prefixLayout(prefix: Prefix = {}): PrefixLayout {
  const setup = prefix.setup ? `${prefix.setup}\n` : "";
  const prelude = prefix.prelude ? `${prefix.prelude}\n` : "";
  return {
    text: setup + prelude,
    setupEnd: setup.length,
    end: setup.length + prelude.length,
    setupLines: prefix.setup ? lines(prefix.setup) : 0,
    preludeLines: prefix.prelude ? lines(prefix.prelude) : 0,
  };
}

/** The document a package sees for `code` after `prefix`. */
export function withPrefix(prefix: Prefix | undefined, code: string): string {
  return prefixLayout(prefix).text + code;
}
