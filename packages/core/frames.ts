/**
 * Which way a frame document is opened (docs/plan.md D88). Two forms, both
 * `<iframe sandbox="allow-scripts">`: the served document, and an inline `srcdoc`
 * made from text the page fetched. `configure({ frames })` chooses:
 *
 * - `"auto"` (the default): the served document when its URL is on the page's own
 *   origin, else the inline frame (a CDN serves no document that runs in a frame:
 *   `.html` as `text/plain`, or with a policy that forbids scripts);
 * - `"inline"`: always the inline frame;
 * - a URL: the document `<url><policy>/<hash>.html`, a copy of the built directory's
 *   `frame/` that the site serves (`playgrounds frames`) or a frame host serves as `text/html`.
 *
 * The inline form needs `configure({ frameDocument })`, the source of its text
 * (`embed.js` and `defineFrom` set it, each checking the text against a hash);
 * without one, `"auto"` serves the document by URL as it always did.
 */
import { type FrameKind, frameSettings } from "./config.ts";

/** A frame document: where it is served, or its text. */
export type FrameSource = { url: string } | { srcdoc: string };

/** The page's origin, when it has one (none on a server). */
const pageOrigin = () => globalThis.location?.origin;

/**
 * The source for `kind`, whose path in `index.json` is `path` (as `frame/wasm/<hash>.html`),
 * under `root`, the directory of that `index.json`.
 */
export async function frameSource(kind: FrameKind, path: string, root: URL): Promise<FrameSource> {
  const { frames, frameDocument } = frameSettings();
  if (frames !== "auto" && frames !== "inline") {
    const where = new URL(frames, globalThis.location?.href);
    return { url: new URL(path.replace(/^frame\//, ""), where).href };
  }
  const url = new URL(path, root);
  if (frames === "auto" && (frameDocument === undefined || url.origin === pageOrigin()))
    return { url: url.href };
  if (frameDocument === undefined)
    throw new Error(
      'configure({ frames: "inline" }) needs a frameDocument: load the elements through embed.js or defineFrom()',
    );
  return { srcdoc: await frameDocument(kind) };
}
