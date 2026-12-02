/**
 * Headers as data (docs/plan.md D17): what each group of paths under the
 * playgrounds' base needs, rendered for the hosts people use. One model,
 * several renderers, so every host gets the same policy.
 *
 *   rules(options)          the header rules for `base`
 *   pageAdditions()         what a page with playgrounds adds to its own CSP
 *   toHeadersFile(rules)    Cloudflare (Pages and Workers static assets) and Netlify `_headers`
 *   toNginx(rules)          `location` blocks
 *   toCaddy(rules)          a `header` block per path
 *   mergeCsp(policy, adds)  a page's CSP with the additions merged in
 *
 * The frame documents need their own CSP: the page's would block their
 * inline script and WebAssembly. So their rule detaches the site's CSP
 * where the host supports it (`_headers`' `! Content-Security-Policy`).
 * Every rule also detaches Cross-Origin-Resource-Policy before setting it,
 * so that a host that joins rules sends one valid value (see `rules`).
 * `X-Frame-Options` is left alone: `frame-ancestors` overrides it in every
 * browser, and some hosts refuse to let a site change it (D18).
 *
 * With `precompressed`, the nginx and Caddy renderers also serve each file's
 * brotli sibling `<file>.br` (packages/build/site.ts) to a browser that
 * accepts it. `_headers` hosts compress by themselves and ignore it.
 */

export interface Frame {
  /** Its path under `base`, as frames.json says (`frame/wasm.<hash>.html`). */
  path: string;
  /** Its policy for the header, without `frame-ancestors`. */
  header: string;
}

export interface Rule {
  /** A path pattern: exact, or ending in `*`. */
  pattern: string;
  /** Headers to detach (`_headers`' `!`) before setting. */
  detach: string[];
  set: Record<string, string>;
  /** Serve `<file>.br` where it exists (nginx and Caddy). */
  precompressed?: boolean;
}

export interface Options {
  /** Where the playgrounds are served, with slashes at both ends: `/playgrounds/`. */
  base: string;
  /** frames.json's entries. */
  frames: Frame[];
  /** Who may frame the frame documents (default `'self'`). */
  frameAncestors?: string;
  /** The directory has brotli siblings (`site.ts --precompress`). */
  precompressed?: boolean;
}

const IMMUTABLE = "public, max-age=31536000, immutable";
const REVALIDATE = "public, max-age=0, must-revalidate";

function normalise(base: string): string {
  const withLeading = base.startsWith("/") ? base : `/${base}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

export function rules(options: Options): Rule[] {
  const base = normalise(options.base);
  const ancestors = options.frameAncestors ?? "'self'";
  const common = {
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
  // A host that joins a site's `/*` rule with these sends a header set in
  // both twice. For CORP that breaks it: Fetch reads `same-origin,
  // same-origin` as no valid policy, so none. So CORP is detached first.
  // X-Content-Type-Options is not: Fetch reads only its first value, so a
  // duplicate `nosniff` is harmless, and some hosts reserve the header and
  // refuse a rule that detaches it.
  const detach = ["Cross-Origin-Resource-Policy"];
  const list: Rule[] = [
    ...options.frames.map((frame) => ({
      pattern: `${base}${frame.path}`,
      detach: ["Content-Security-Policy", ...detach],
      set: {
        ...common,
        "Content-Security-Policy": `${frame.header}; frame-ancestors ${ancestors}`,
        "Cache-Control": IMMUTABLE,
      },
    })),
    // Package directories are named by their content (`<id>.<hash>/`).
    { pattern: `${base}packages/*`, detach, set: { ...common, "Cache-Control": IMMUTABLE } },
    { pattern: `${base}index.json`, detach, set: { ...common, "Cache-Control": REVALIDATE } },
    { pattern: `${base}frames.json`, detach, set: { ...common, "Cache-Control": REVALIDATE } },
    { pattern: `${base}element/*`, detach, set: { ...common, "Cache-Control": REVALIDATE } },
  ];
  return options.precompressed ? list.map((rule) => ({ ...rule, precompressed: true })) : list;
}

/** The sources a page with playgrounds adds to its own CSP (same origin as the page). */
export function pageAdditions(): Record<string, string[]> {
  return {
    "frame-src": ["'self'"],
    "connect-src": ["'self'"],
    "script-src": ["'self'"],
    "img-src": ["blob:"],
  };
}

/** A page's CSP with the additions merged into it, each source once. */
export function mergeCsp(policy: string, additions: Record<string, string[]>): string {
  const directives = new Map<string, string[]>();
  for (const part of policy.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) directives.set(name, sources);
  }
  for (const [name, sources] of Object.entries(additions)) {
    const current = directives.get(name) ?? [...(directives.get("default-src") ?? [])];
    const filtered = current.filter((s) => s !== "'none'");
    for (const s of sources) if (!filtered.includes(s)) filtered.push(s);
    directives.set(name, filtered);
  }
  return [...directives].map(([name, sources]) => [name, ...sources].join(" ")).join("; ");
}

/**
 * Cloudflare's and Netlify's `_headers`: a pattern, then its headers indented.
 *
 * Both hosts serve an HTML file at its path without `.html` and redirect the
 * `.html` request there (Cloudflare's `html_handling`, Netlify's pretty URLs),
 * and match `_headers` against the path they serve. So a rule for an exact
 * `.html` path is written for that path too, else the frame document gets the
 * site's own policy (`frame-ancestors 'none'`) and cannot load.
 */
export function toHeadersFile(list: Rule[]): string {
  const lines: string[] = [];
  const write = (pattern: string, rule: Rule) => {
    lines.push(pattern);
    for (const name of rule.detach) lines.push(`  ! ${name}`);
    for (const [name, value] of Object.entries(rule.set)) lines.push(`  ${name}: ${value}`);
  };
  for (const rule of list) {
    write(rule.pattern, rule);
    if (rule.pattern.endsWith(".html")) write(rule.pattern.slice(0, -".html".length), rule);
  }
  for (const line of lines)
    if (line.length > 2000)
      throw new Error(`a _headers line is over 2,000 characters: ${line.slice(0, 60)}…`);
  return `${lines.join("\n")}\n`;
}

const quote = (value: string) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

/**
 * nginx `location` blocks. nginx drops every inherited `add_header` in a
 * location that sets one, so these blocks detach the site's headers by
 * construction: repeat in them any other header the site needs everywhere.
 * A precompressed rule turns on `brotli_static`, from the ngx_brotli module,
 * and `gzip_vary`, with which it sends `Vary: Accept-Encoding`.
 */
export function toNginx(list: Rule[]): string {
  return list
    .map((rule) => {
      const location = rule.pattern.endsWith("*")
        ? `location ^~ ${rule.pattern.slice(0, -1)}`
        : `location = ${rule.pattern}`;
      const lines = Object.entries(rule.set).map(
        ([name, value]) => `    add_header ${name} ${quote(value)} always;`,
      );
      if (rule.precompressed) lines.push("    brotli_static on;", "    gzip_vary on;");
      return `${location} {\n${lines.join("\n")}\n}`;
    })
    .join("\n\n")
    .concat("\n");
}

/**
 * Caddy: a named matcher and a `header` block per rule. Each header is set
 * deferred (`>Name`), after every other handler, so these win over a site's
 * own `header /*` whichever comes first and send one value. A `-Name` in the
 * same block would delete the value just set: Caddy runs deletions after sets.
 * A precompressed rule adds a `file_server` with `precompressed br` on the
 * same matcher. Caddy orders a directive with a matcher before the site's
 * own `file_server` without one, so it serves these paths.
 */
export function toCaddy(list: Rule[]): string {
  return list
    .map((rule, i) => {
      const lines = Object.entries(rule.set).map(
        ([name, value]) => `\t>${name} ${quote(value)}`,
      );
      const serve = rule.precompressed
        ? `\nfile_server @playgrounds${i} {\n\tprecompressed br\n}`
        : "";
      return `@playgrounds${i} path ${rule.pattern}\nheader @playgrounds${i} {\n${lines.join("\n")}\n}${serve}`;
    })
    .join("\n\n")
    .concat("\n");
}
