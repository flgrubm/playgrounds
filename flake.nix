# playgrounds: in-browser code playgrounds as a framework (language packages,
# a sandboxed engine frame, a framework-free core, a Solid UI and a
# <code-playground> element) and the languages built on it. docs/plan.md has
# the architecture and its decisions.
#
# A flake in the dendritic pattern (flake-parts + import-tree): every .nix
# file under modules/ is a
# flake-parts module, discovered automatically, and implements one concern
# (a path segment starting with `_' is skipped: helpers a module imports by
# hand). This file declares the inputs and nothing else.
{
  description = "In-browser code playgrounds: a framework for language packages, and OCaml, OxCaml, Koka, Effekt and Haskell on it";

  inputs = {
    # The project-hosted channel tarball, not `github:nixos/nixpkgs/...': the
    # same Hydra-tested revision, off GitHub's rate limits, still locked to a
    # revision (the Lockable HTTP Tarball Protocol).
    nixpkgs.url = "https://channels.nixos.org/nixpkgs-unstable/nixexprs.tar.zst";

    flake-parts = {
      url = "github:hercules-ci/flake-parts";
      inputs.nixpkgs-lib.follows = "nixpkgs";
    };

    import-tree.url = "github:denful/import-tree";

    devshell = {
      url = "github:numtide/devshell";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    treefmt-nix = {
      url = "github:numtide/treefmt-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # Koka's compiler and language server. No release carries the in-browser
    # compiler (3.2.9 is the newest release); the `dev' branch does, so
    # koka-dev is a commit of it, named in the URL: moving it is a decision
    # (modules/languages/koka.nix says how), not an update.
    koka-dev = {
      url = "github:koka-lang/koka/2d0d6f485107f4d0ff46e72b03ff3289220a316b";
      flake = false;
    };

    # The packaging of GHC's WebAssembly backend, at the commit Koka's own
    # workflow pins. Its flake would bring a second nixpkgs, so only its
    # package files are used, called with ours (Koka and, later, Haskell).
    ghc-wasm-meta = {
      url = "gitlab:haskell-wasm/ghc-wasm-meta/8079eb96bbc63823d99ad8acaff0765532625474?host=gitlab.haskell.org";
      flake = false;
    };

    # OxCaml's toolchain (modules/languages/oxcaml.nix). nixpkgs has none of
    # it: OxCaml ships as an opam repository layered over the official one,
    # and tweag's opam-nix runs opam's own solver over both. Each is pinned
    # to the commit the toolchain was built from; moving one is a decision
    # (the solve and the compiler build again), not an update.
    opam-nix = {
      url = "github:tweag/opam-nix/c6a5487ee20d976bb4eb08c0c92a693178206eb4";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        nixpkgs-llvm17.follows = "nixpkgs";
        nixpkgs-python38.follows = "nixpkgs";
        nixpkgs-python39.follows = "nixpkgs";
        opam-repository.follows = "opam-repository";
      };
    };

    opam-repository = {
      url = "github:ocaml/opam-repository/1d0a8160d1276eb67821c3c42a91ce8bf4e8476e";
      flake = false;
    };

    oxcaml-opam-repository = {
      url = "github:oxcaml/opam-repository/afddc8337950dbc02863fe30ae58735a1cf2719f";
      flake = false;
    };

    # Rust toolchains for WebAssembly: Python's language server, ty, built
    # from Astral's ruff monorepo (modules/languages/python.nix), and the Rust
    # package's rust-analyzer (modules/languages/rust.nix). rust-overlay gives
    # a pinned stable compiler with the wasm32 target and `rust-src` (the
    # standard library's sources, which rust-analyzer reads); nixpkgs' rustc
    # has neither at a fixed version. crane builds a Cargo workspace in two
    # steps, the locked dependencies and then the crate, so that an edit to
    # the crate does not rebuild its dependencies. Neither has a channel
    # tarball; the lock pins both.
    rust-overlay = {
      url = "github:oxalica/rust-overlay";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    crane.url = "github:ipetkov/crane";

    # deduxit's logic suites, built for WebAssembly (`packages.deduxit-web'),
    # behind the logic packages (modules/languages/logic.nix, D37), at a
    # release tag: the packages move with deduxit's releases. It follows
    # this flake's nixpkgs and Rust inputs, so that one Rust toolchain and one
    # wasm-bindgen serve both; its other inputs (the Rocq library, the model
    # checker) are only evaluated for its own checks.
    deduxit = {
      url = "github:deduxit/deduxit/v0.9.0";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        flake-parts.follows = "flake-parts";
        import-tree.follows = "import-tree";
        devshell.follows = "devshell";
        treefmt-nix.follows = "treefmt-nix";
        rust-overlay.follows = "rust-overlay";
        crane.follows = "crane";
      };
    };
  };

  outputs = inputs: inputs.flake-parts.lib.mkFlake { inherit inputs; } (inputs.import-tree ./modules);
}
