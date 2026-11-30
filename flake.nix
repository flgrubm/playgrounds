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
  };

  outputs = inputs: inputs.flake-parts.lib.mkFlake { inherit inputs; } (inputs.import-tree ./modules);
}
