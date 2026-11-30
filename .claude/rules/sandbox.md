---
paths:
  - "packages/frame/**"
  - "packages/core/**"
  - "packages/conformance/node-*.ts"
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
- **Escape tests.** Every change to the frame or its policies keeps the Playwright escape
  tests (origin, cookies, storage, network, `parent`, `top`) passing in Chromium, Firefox
  and WebKit.
