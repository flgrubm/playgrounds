---
paths:
  - "flake.nix"
  - "modules/**"
  - ".envrc"
---

# The flake's modules

The dendritic pattern: flake-parts, import-tree, one module per concern.

- **`flake.nix` holds only inputs.** It hands `modules/` to flake-parts through import-tree.
- **One concern per file.** Every `.nix` file under `modules/` is a flake-parts module,
  found automatically. A path segment starting with `_` is skipped: a helper a module
  imports by hand.
- **Header comment first.** Every module opens with what it builds and why each non-obvious
  choice. Change the comment with the code.
- **Share values through options,** declared where they belong (`nodejs`, `fileSets`,
  `npmTask`, `playwrightBrowsers`), never by importing another module's file.
- **Sources are filesets of exactly what a derivation reads** (`lib.fileset.toSource`), so an
  edit elsewhere rebuilds nothing. A new file a check reads goes into its fileset.
- **A language package** is one module, `modules/languages/<id>.nix`: it builds the package
  with `lib.mkLanguage`, offers `packages.<id>` and `flake.playgroundEngines.<id>` (and
  `lib.mk<Lang>Engine pkgs { … }` if it takes arguments), and adds `<id>-conformance` and
  `<id>-examples` (`lib.checkLanguage`). The other files it touches are listed in
  `docs/guide.md`, "In this repository"; among them `packages.e2e-packages`
  (`modules/e2e.nix`), so that the browser tests see it.
- **Checks** are named after what they check (`unit`, `typecheck`, `lint`, `claude-hooks`).
  Every check runs in `nix flake check`.
- **Nix sees only what jj has snapshotted.** A hook snapshots before each `nix` command; if
  a new file is missing from a build, run `jj st`.
- **IFD only behind an option.** Import-from-derivation (OxCaml's opam solve) is evaluated
  only when that language is enabled.
- **After a change:** `nix flake check` (the dev shell's `check`), and `nix flake show` for a
  quick look at the outputs.
