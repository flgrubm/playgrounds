# Rust template

The λ-calculus as a language package, with its server written in Rust and built to
WebAssembly. Copy this directory to start a language (`docs/guide.md` §2).

Licence: 0BSD. A copy owes nothing, not even a notice; set `license` in `source.json` to
your own. The module links `serde_json` and `wasm-bindgen`, whose licences (MIT OR
Apache-2.0, with `zmij` MIT) a built package's `crates.NOTICE.txt` carries. A copy that
depends on the protocol package (`code-playgrounds/protocol`, MIT OR Apache-2.0) takes that
package's licence for that dependency.
