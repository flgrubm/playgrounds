# This flake's own playgrounds directory, and the checks of what the root
# modules offer other flakes (modules/playgrounds.nix, consumer-lib.nix,
# engine-lib.nix; docs/plan.md D17, D19, D70).
#
#   packages.echo           the conformance kit's echo language, as a demo
#   packages.playgrounds    this flake's own, with every language it builds
#   checks.playgrounds      it assembles, and index.json lists each package
#   checks.playgrounds-nested   echo under a nested base, precompressed
#   checks.flake-module     a consumer flake that enables the same languages
#                           through flakeModules.default gets the same packages,
#                           locks only nixpkgs and flake-parts (the root's two
#                           inputs: the languages' inputs are the partition's),
#                           and `engine', `id' and `aliases' name languages
#   checks.flake-module-merge   two modules' engine arguments merge
#   checks.rename-package   a renamed package keeps its files and its
#                           `languageId', and has the new id and aliases
#   checks.partition-pins   the partition's nixpkgs and flake-parts are the
#                           root's revisions (nix/inputs/flake.lock)
#   checks.all-systems-eval every system's packages, checks and dev shell
#                           evaluate to a derivation path, so that nothing
#                           reads a build's output at evaluation time on the
#                           wrong system (D4)
{
  inputs,
  lib,
  self,
  ...
}:
let
  rootLock = lib.importJSON ../../flake.lock;
  partitionLock = lib.importJSON ../../nix/inputs/flake.lock;
in
{
  perSystem =
    {
      config,
      pkgs,
      system,
      ...
    }:
    let
      # Every language this flake builds, the demo included; not the templates.
      languages = [
        "echo"
        "ocaml"
        "oxcaml"
        "koka"
        "javascript"
        "typescript"
        "effekt"
        "rust"
        "gleam"
        "agda"
        "logic"
        "linear-logic"
        "modal-logic"
        "lambda"
        "calculus"
        "python"
        "lua"
        "rocq"
        "haskell"
        "sql"
        "sml"
        "typst"
        "prolog"
        "scheme"
      ];
      echoDir = ../../packages/conformance/fixtures/echo;
      echo = self.lib.mkLanguage pkgs {
        id = "echo";
        src = echoDir;
        source = lib.importJSON (echoDir + "/source.json");
      };

      # A consumer flake of this one: its own inputs are those of the root.
      consumer =
        modules:
        inputs.flake-parts.lib.mkFlake
          {
            inputs = {
              inherit (inputs) nixpkgs flake-parts;
              self = {
                outPath = ./.;
                inputs = { };
              };
            };
          }
          {
            debug = true;
            systems = [ system ];
            imports = [ self.flakeModules.default ] ++ modules;
            perSystem._module.args.pkgs = pkgs;
          };

      # What the root's lock holds: a consumer that makes nixpkgs and
      # flake-parts follow adds only this flake's node to its own.
      rootNodes = lib.attrNames (removeAttrs rootLock.nodes [ "root" ]);
    in
    {
      packages.echo = echo;
      packages.playgrounds = self.lib.mkPlaygrounds pkgs {
        packages = map (id: config.packages.${id}) languages;
      };

      checks.playgrounds = self.lib.checkPlaygrounds pkgs config.packages.playgrounds;

      checks.flake-module =
        let
          site = consumer [
            {
              perSystem.playgrounds.languages = lib.genAttrs languages (_: {
                enable = true;
              });
            }
          ];
          # A consumer's lock: its root, this flake's node (`playgrounds') and
          # the two inputs that follow, never the partition's.
          expectedNodes = [
            "flake-parts"
            "nixpkgs"
          ];
        in
        assert lib.assertMsg (lib.sort lib.lessThan rootNodes == expectedNodes)
          "the root flake.lock holds ${toString rootNodes}, not only nixpkgs and flake-parts: a consumer's lock grows";
        assert lib.assertMsg (
          lib.attrNames rootLock.nodes.root.inputs == expectedNodes
        ) "the root flake has inputs beyond nixpkgs and flake-parts";
        pkgs.runCommand "check-flake-module" { nativeBuildInputs = [ pkgs.jq ]; } ''
          sorted() { jq -S '.packages | sort_by(.id)' "$1/index.json"; }
          diff <(sorted ${
            site.allSystems.${system}.packages.playgrounds
          }) <(sorted ${config.packages.playgrounds})
          touch $out
        '';

      # A language by `engine', `id' and `aliases', and an entry with a package:
      # evaluated, not built (the packages are named by their ids).
      checks.flake-module-names =
        let
          site = consumer [
            {
              perSystem.playgrounds.languages = {
                ocaml.enable = true;
                ocaml-optics = {
                  engine = "ocaml";
                  aliases = [ "optics" ];
                };
                py = {
                  engine = "python";
                  name = "Python 3";
                };
                theirs = {
                  package = echo;
                  id = "theirs";
                };
                echo.package = echo;
              };
            }
          ];
          made = site.allSystems.${system}.playgrounds.languagePackages;
        in
        assert lib.assertMsg (
          lib.attrNames made == [
            "echo"
            "ocaml"
            "ocaml-optics"
            "py"
            "theirs"
          ]
        ) "languages: ${toString (lib.attrNames made)}";
        assert lib.assertMsg (made.ocaml.name == "playground-ocaml") "ocaml: ${made.ocaml.name}";
        assert lib.assertMsg (
          made.ocaml-optics.name == "playground-ocaml-optics"
        ) "ocaml-optics: ${made.ocaml-optics.name}";
        assert lib.assertMsg (made.py.name == "playground-py") "py: ${made.py.name}";
        assert lib.assertMsg (made.theirs.name == "playground-theirs") "theirs: ${made.theirs.name}";
        assert lib.assertMsg (made.echo == echo) "echo is the package itself";
        pkgs.runCommand "check-flake-module-names" { } "touch $out";

      # Two modules add to one engine's collections: their values merge.
      checks.flake-module-merge =
        let
          site = consumer [
            {
              perSystem.playgrounds.languages = {
                ocaml.libraries = [ "a" ];
                koka.modules.x = "x.kk";
                haskell.packages = [ "lens" ];
              };
            }
            {
              perSystem.playgrounds.languages = {
                ocaml.libraries = [ "b" ];
                koka.modules.y = "y.kk";
                haskell.packages = _: [ "optics" ];
                haskell.language = "GHC2021";
              };
            }
          ];
          merged = site.allSystems.${system}.playgrounds.languages;
          got = {
            ocaml = lib.sort lib.lessThan merged.ocaml.libraries;
            koka = merged.koka.modules;
            haskell = lib.sort lib.lessThan merged.haskell.packages;
            inherit (merged.haskell) language;
          };
          want = {
            ocaml = [
              "a"
              "b"
            ];
            koka = {
              x = "x.kk";
              y = "y.kk";
            };
            haskell = [
              "lens"
              "optics"
            ];
            language = "GHC2021";
          };
        in
        assert lib.assertMsg (got == want) "merged engine arguments: ${builtins.toJSON got}";
        pkgs.runCommand "check-flake-module-merge" { } "touch $out";

      checks.playgrounds-nested =
        let
          nested = self.lib.mkPlaygrounds pkgs {
            base = "/chat/playgrounds/";
            precompress = true;
            packages = [ echo ];
          };
        in
        pkgs.runCommand "check-playgrounds-nested"
          {
            nativeBuildInputs = [
              pkgs.jq
              pkgs.brotli
            ];
          }
          ''
            dir=${nested}
            path=$(jq -r '.packages[0].path' "$dir/index.json")
            # The index says the base the header files were rendered for.
            [ "$(jq -r '.headers.base' "$dir/index.json")" = /chat/playgrounds/ ]
            # Every rule is under the nested base; each frame policy has its own, over its directory.
            for policy in $(jq -r '.frames | keys[]' "$dir/index.json"); do
              grep -qx "/chat/playgrounds/frame/$policy/\*" "$dir/headers/_headers"
            done
            for f in $(jq -r '.frames[]' "$dir/index.json"); do
              [ -s "$dir/$f.br" ] || { echo "no $f.br" >&2; exit 1; }
            done
            grep -qx "/chat/playgrounds/blobs/\*" "$dir/headers/_headers"
            grep -qx "/chat/playgrounds/packages/\*" "$dir/headers/_headers"
            grep -q "location ^~ /chat/playgrounds/packages/" "$dir/headers/nginx.conf"
            grep -q "brotli_static on;" "$dir/headers/nginx.conf"
            grep -q "precompressed br" "$dir/headers/Caddyfile"
            # Caddy deletes after it sets, so a `-Name` would remove what the block sets.
            grep -qP '^	>Content-Security-Policy "' "$dir/headers/Caddyfile"
            ! grep -qP '^	-' "$dir/headers/Caddyfile"
            ! grep -v '^\(/chat/playgrounds/\|  \)' "$dir/headers/_headers"
            # A sibling decodes to its file; the headers have none.
            for f in index.json headers.json element/code-playground.js "$path"manifest.json $(cd "$dir" && echo blobs/*.js); do
              brotli -dc "$dir/$f.br" | cmp - "$dir/$f"
            done
            [ -z "$(find "$dir/headers" -name '*.br')" ]
            touch $out
          '';

      checks.rename-package =
        let
          renamed = self.lib.renamePackage pkgs echo {
            id = "echo-two";
            name = "Echo two";
            aliases = [ "e2" ];
          };
        in
        pkgs.runCommand "check-rename-package" { nativeBuildInputs = [ pkgs.jq ]; } ''
          dir=${renamed}
          jq -e '.id == "echo-two" and .name == "Echo two" and .aliases == ["e2"] and .languageId == "echo"' \
            "$dir/manifest.json"
          # The files are the original's, linked; only the manifest is new.
          [ ! -L "$dir/manifest.json" ]
          cmp "$dir/server.js" ${echo}/server.js
          [ -L "$dir/server.js" ]
          touch $out
        '';

      # The partition's inputs that the root also has are at the root's revisions.
      checks.partition-pins =
        let
          pinned =
            name:
            rootLock.nodes.${name}.locked == partitionLock.nodes.${name}.locked
            || throw "nix/inputs/flake.lock has ${name} at another revision than flake.lock: nix flake update --flake ./nix/inputs ${name}, or nix flake lock --update-input in the root";
        in
        assert lib.all pinned [
          "nixpkgs"
          "flake-parts"
        ];
        pkgs.runCommand "check-partition-pins" { } "touch $out";

      checks.all-systems-eval =
        let
          # OxCaml's opam packages are solved by opam-nix, which imports the
          # solver's output from a derivation: evaluating that for a system
          # that cannot build here fails, whatever this repository does. The
          # OxCaml package and what holds every language are left out; every
          # other output, Gleam's and ty's crates included, is read as a
          # derivation path alone.
          opamBound =
            name:
            lib.hasInfix "oxcaml" name
            || lib.elem name [
              "e2e-packages"
              "e2e"
              "playgrounds"
              "flake-module"
              "site"
              "playgrounds-site"
            ];
          systems = lib.attrNames self.packages;
          paths = lib.concatMap (
            s:
            lib.concatMap
              (
                output:
                lib.mapAttrsToList (_: drv: drv.drvPath) (
                  # Not itself: its text would hold its own path.
                  lib.filterAttrs (n: _: n != "all-systems-eval" && !opamBound n) (self.${output}.${s} or { })
                )
              )
              [
                "packages"
                "checks"
                "devShells"
              ]
          ) systems;
        in
        pkgs.writeText "all-systems-eval" (
          lib.concatMapStringsSep "\n" builtins.unsafeDiscardStringContext paths
        );
    };
}
