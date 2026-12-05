---
paths:
  - "packages/frame/**"
  - "packages/core/**"
  - "packages/conformance/node-*.ts"
  - "packages/remote/**"
  - "tests/**"
---

# Containment

A package's code is untrusted: a reader's program can make a worker say anything. These
hold everywhere (`docs/plan.md` D5–D7, approved 2026-11-30):

- **The frame is `<iframe sandbox="allow-scripts">`, never with `allow-same-origin`.** The two
  together let the frame lift its own sandbox. A check fails on the word in any bundle.
- **No network from the frame or its workers.** Its policy has `default-src 'none'` and no
  `connect-src`. The page fetches the package and hands the files over.
- **The frame starts nothing unless sandboxed:** it refuses to run when `self.origin` is not
  `"null"`.
- **`'unsafe-eval'` only in the `eval` frame policy,** `'wasm-unsafe-eval'` only in the frame
  policies. Never in a page's policy.
- **Validate both ways.** The page checks every message from the frame (`parseMessage`,
  `checkItem`); the frame checks every message from the page. Strict shapes between page and
  frame.
- **Strings are text.** Output never becomes markup on the page. `text/html` and custom kinds
  render only in a renderer frame of their own.
- **Nothing runs by itself.** Not on load, not from a URL, not from a shared or loaded
  program. Running needs the reader's action.
- **No cross-origin isolation.** No package may need SharedArrayBuffer (D7).
- **A remote is opened by the page's core, on the reader's action.** Never from a frame or a
  worker; never before `activate()` or `run()`.
- **The site names the remote.** Its URL comes from `index.json` or `configure()`; never from a
  manifest, an element or a message.
- **The reader consents first.** Code goes to a remote only through a call that carries
  `remote: true` from a control naming the host, unless the site set `consent: "site"`.
- **A remote's words are a worker's.** Checked the same way; text, never markup.
- **A remote worker has no network** and sees only its own closure and its session's directory.
- **No page, element or manifest names a remote** (`docs/plan.md` D78). `remote` is `"off"` or
  a key of `configure({ remotes })`; a URL there is the error `remote-unknown`. The consent
  value is `consent: "site"`, the default `"ask"`.
- **Two frame forms, both `sandbox="allow-scripts"`.** The served frame, and an inline `srcdoc`
  frame made only when `frames: "auto"` finds the files cross-origin. The inline frame must say
  `hello` within 2 s, else it is removed and `frame-policy` is raised: never assume a page's
  policy allows it. Both refuse to run unless `self.origin` is `"null"`. The escape tests run
  for each form.
- **The hash chain.** Files from a CDN are checked by hash before anything runs: the page's
  `integrity` pins `embed.js`, which holds the SHA-384 of every module, frame document, sheet and
  catalogue of its release. Modules load as `<script type="module" integrity crossorigin>`,
  leaves first, each awaited, stopping at the first refusal, then `import()`; a lazy chunk goes
  through the same guard before its `import()`. An inline frame's document is fetched with
  `integrity`. Data (index, manifest, grammar, workers' files) is checked by the hashes each
  file above it holds. `embed.js` names no language.
- **The framed embed.** `embed.html` ignores any remote and runs local variants only; it runs
  nothing until its reader acts or the parent calls `run()`. The inner page takes messages only
  from `window.parent`, the client only from its iframe's `contentWindow` (then from that
  origin); a closed set of message types, strict shapes, ten-second timeouts, no `eval`,
  `Function` or dynamic import from a message. The client's outer iframe has no `sandbox`
  attribute (a cross-origin page), and the `allow-same-origin` bundle check passes on it.
- **Page-supplied configuration is narrow.** `upgrade()` reads only the code, its language
  class and `data-pg-*` of `id`, `depends-on`, `markers`, `argv`, `title`, `label`, `tabs`;
  `/regex/` markers never from an upgraded `<pre>`, a share link or storage. The static view
  renders only safe kinds as escaped text.
- **Escape tests.** Every change to the frame or its policies keeps the Playwright escape
  tests (origin, cookies, storage, network, `parent`, `top`) passing in Chromium, Firefox
  and WebKit.
