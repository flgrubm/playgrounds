# Playgrounds for a site, and the flake module other flakes use to get them
# (docs/plan.md D17, D19).
#
#   lib.mkPlaygrounds { pkgs, base ? "/playgrounds/", precompress ? false, packages }
#       A directory to serve at `base`: the frame documents, the element,
#       each package in a directory named by its content, index.json, and
#       headers/{_headers,nginx.conf,Caddyfile} (packages/build/site.ts).
#       `precompress` adds a brotli `<file>.br` beside each file a host
#       would compress, and headers that serve them from nginx and Caddy.
#   flake.playgroundEngines.<id> = pkgs: args: package
#       How a language's package is built with arguments (such as OCaml's
#       `libraries'); a language's module adds its own.
#   flakeModules.default
#       For dendritic consumers, per system:
#         playgrounds.languages.<id> = { enable = true; …args };
#       The engines' collection arguments merge across modules: `libraries`,
#       `modules`, `sources` (lists concatenate, attribute sets join by
#       name), `packages` and `extensions` (lists; a function of
#       `pkgs.haskellPackages` becomes its list). So a project's module can
#       add its libraries beside a site's own.
#         playgrounds.custom.<id> = <a package from lib.mkLanguage>;
#         playgrounds.base = "/playgrounds/";
#         playgrounds.precompress = false;
#       gives packages.playgrounds.
#
#   packages.echo           the conformance kit's echo language, as a demo
#   packages.playgrounds    this flake's own, with every language it builds
#   checks.playgrounds      it assembles, and index.json lists each package
#   checks.playgrounds-nested   echo under a nested base, precompressed
#   checks.flake-module     a consumer flake that enables the same languages
#                           through flakeModules.default gets the same packages
{
  config,
  inputs,
  lib,
  withSystem,
  ...
}:
let
  tools = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference (lib.fileset.unions [
      ../packages/protocol
      ../packages/build
      ../packages/headers
    ]) (lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name || f.name == "golden") ../packages);
  };

  mkPlaygrounds =
    {
      pkgs,
      base ? "/playgrounds/",
      precompress ? false,
      packages,
    }:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "playgrounds" { nativeBuildInputs = [ pkgs.nodejs_24 ]; } ''
        node ${tools}/packages/build/site.ts ${lib.optionalString precompress "--precompress"} \
          $out ${lib.escapeShellArg base} \
          ${config.packages.frame} ${config.packages.element} ${lib.escapeShellArgs packages}
      ''
    );

  engines = config.flake.playgroundEngines;
  self = inputs.self;

  # What a consumer's flake imports.
  flakeModule =
    { flake-parts-lib, lib, ... }:
    {
      options.perSystem = flake-parts-lib.mkPerSystemOption (
        {
          config,
          pkgs,
          system,
          ...
        }:
        let
          cfg = config.playgrounds;
          builtIn =
            id: args:
            if engines ? ${id} then
              engines.${id} pkgs args
            else if args == { } && self.packages.${system} ? ${id} then
              self.packages.${system}.${id}
            else
              throw "playgrounds: no built-in language ${id}${
                lib.optionalString (args != { }) " that takes arguments"
              }";
          enabled = lib.filterAttrs (_: l: l.enable) cfg.languages;
          # An engine's arguments: those set, its defaults for the rest.
          argsOf = l: lib.filterAttrs (_: v: v != null) (removeAttrs l [ "enable" ]);
          packages = lib.mapAttrsToList (id: l: builtIn id (argsOf l)) enabled ++ lib.attrValues cfg.custom;
          # Collections that several modules may add to.
          collection = lib.types.nullOr (
            lib.types.either (lib.types.listOf lib.types.raw) (lib.types.attrsOf lib.types.raw)
          );
          list = lib.types.nullOr (lib.types.listOf lib.types.raw);
          collectionOption =
            description:
            lib.mkOption {
              type = collection;
              default = null;
              inherit description;
            };
        in
        {
          options.playgrounds = {
            base = lib.mkOption {
              type = lib.types.str;
              default = "/playgrounds/";
              description = "Where the site serves the playgrounds.";
            };
            precompress = lib.mkOption {
              type = lib.types.bool;
              default = false;
              description = "Write a brotli `<file>.br` beside each file a host would compress, for nginx (ngx_brotli) and Caddy.";
            };
            languages = lib.mkOption {
              type = lib.types.attrsOf (
                lib.types.submodule {
                  freeformType = lib.types.attrsOf lib.types.raw;
                  options = {
                    enable = lib.mkEnableOption "this built-in language";
                    libraries = collectionOption "Libraries to build in (OCaml: a list; OxCaml: by name).";
                    modules = collectionOption "Modules to build in (Agda: a list; Koka, Effekt: by name).";
                    sources = collectionOption "Sources to build in, by name (OxCaml).";
                    packages = lib.mkOption {
                      type = lib.types.nullOr (
                        lib.types.coercedTo (lib.types.functionTo (lib.types.listOf lib.types.raw)) (
                          f: f pkgs.haskellPackages
                        ) (lib.types.listOf lib.types.raw)
                      );
                      default = null;
                      description = "Hackage packages, as names, packages, or a function of `pkgs.haskellPackages` (Haskell).";
                    };
                    extensions = lib.mkOption {
                      type = list;
                      default = null;
                      description = "Language extensions on by default (Haskell).";
                    };
                  };
                }
              );
              default = { };
              description = "Built-in languages, by id, with the arguments of their engine (such as `libraries`).";
            };
            custom = lib.mkOption {
              type = lib.types.attrsOf lib.types.package;
              default = { };
              description = "Packages of other languages, made with `lib.mkLanguage`.";
            };
          };
          config.packages = lib.mkIf (packages != [ ]) {
            playgrounds = self.lib.mkPlaygrounds {
              inherit pkgs packages;
              inherit (cfg) base precompress;
            };
          };
        }
      );
    };
in
{
  imports = [ inputs.flake-parts.flakeModules.flakeModules ];

  options.flake.playgroundEngines = lib.mkOption {
    type = lib.types.lazyAttrsOf lib.types.raw;
    default = { };
    description = "Per language id, `pkgs: args: package`: its package built with arguments.";
  };

  config = {
    flake.lib.mkPlaygrounds = mkPlaygrounds;
    flake.flakeModules.default = flakeModule;

    perSystem =
      {
        config,
        pkgs,
        system,
        ...
      }:
      let
        echoDir = ../packages/conformance/fixtures/echo;
        echo = inputs.self.lib.mkLanguage pkgs {
          id = "echo";
          src = echoDir;
          source = lib.importJSON (echoDir + "/source.json");
        };
      in
      {
        packages.echo = echo;
        packages.playgrounds = mkPlaygrounds {
          inherit pkgs;
          packages = [
            echo
            config.packages.ocaml
            config.packages.oxcaml
            config.packages.koka
            config.packages.javascript
            config.packages.typescript
            config.packages.effekt
            config.packages.rust
            config.packages.gleam
            config.packages.agda
            config.packages.logic
            config.packages."linear-logic"
            config.packages."modal-logic"
            config.packages.lambda
            config.packages.calculus
            config.packages.python
            config.packages.lua
            config.packages.rocq
            config.packages.haskell
            config.packages.sql
            config.packages.sml
            config.packages.typst
            config.packages.prolog
            config.packages.scheme
          ];
        };

        checks.flake-module =
          let
            consumer =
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
                  systems = [ system ];
                  imports = [ inputs.self.flakeModules.default ];
                  perSystem = {
                    _module.args.pkgs = pkgs;
                    playgrounds.languages = {
                      echo.enable = true;
                      ocaml.enable = true;
                      oxcaml.enable = true;
                      koka.enable = true;
                      javascript.enable = true;
                      typescript.enable = true;
                      effekt.enable = true;
                      rust.enable = true;
                      gleam.enable = true;
                      agda.enable = true;
                      logic.enable = true;
                      "linear-logic".enable = true;
                      "modal-logic".enable = true;
                      lambda.enable = true;
                      calculus.enable = true;
                      python.enable = true;
                      lua.enable = true;
                      rocq.enable = true;
                      haskell.enable = true;
                      sql.enable = true;
                      sml.enable = true;
                      typst.enable = true;
                      prolog.enable = true;
                      scheme.enable = true;
                    };
                  };
                };
          in
          pkgs.runCommand "check-flake-module" { nativeBuildInputs = [ pkgs.jq ]; } ''
            sorted() { jq -S '.packages | sort_by(.id)' "$1/index.json"; }
            diff <(sorted ${consumer.packages.${system}.playgrounds}) <(sorted ${config.packages.playgrounds})
            touch $out
          '';

        # Two modules add to one engine's collections: their values merge.
        checks.flake-module-merge =
          let
            consumer =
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
                  imports = [
                    inputs.self.flakeModules.default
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
                  perSystem._module.args.pkgs = pkgs;
                };
            languages = consumer.allSystems.${system}.playgrounds.languages;
            got = {
              ocaml = lib.sort lib.lessThan languages.ocaml.libraries;
              koka = languages.koka.modules;
              haskell = lib.sort lib.lessThan languages.haskell.packages;
              inherit (languages.haskell) language;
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
            nested = mkPlaygrounds {
              inherit pkgs;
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
              # Every rule is under the nested base; each frame document has its own.
              for f in $(jq -r '.[].path' "$dir/frames.json"); do
                grep -qx "/chat/playgrounds/$f" "$dir/headers/_headers"
                [ -s "$dir/$f.br" ] || { echo "no $f.br" >&2; exit 1; }
              done
              grep -qx "/chat/playgrounds/packages/\*" "$dir/headers/_headers"
              grep -q "location ^~ /chat/playgrounds/packages/" "$dir/headers/nginx.conf"
              grep -q "brotli_static on;" "$dir/headers/nginx.conf"
              grep -q "precompressed br" "$dir/headers/Caddyfile"
              ! grep -v '^\(/chat/playgrounds/\|  \)' "$dir/headers/_headers"
              # A sibling decodes to its file; the headers have none.
              for f in index.json frames.json element/code-playground.js "$path"manifest.json "$path"server.js; do
                brotli -dc "$dir/$f.br" | cmp - "$dir/$f"
              done
              [ -z "$(find "$dir/headers" -name '*.br')" ]
              touch $out
            '';

        checks.playgrounds = pkgs.runCommand "check-playgrounds" { nativeBuildInputs = [ pkgs.jq ]; } ''
          dir=${config.packages.playgrounds}
          for f in frames.json index.json element/code-playground.js headers/_headers headers/nginx.conf headers/Caddyfile; do
            [ -s "$dir/$f" ] || { echo "missing $f" >&2; exit 1; }
          done
          path=$(jq -r '.packages[] | select(.id == "echo") | .path' "$dir/index.json")
          [[ "$path" =~ ^packages/echo\.[0-9a-f]{12}/$ ]] || { echo "bad path $path" >&2; exit 1; }
          [ -s "$dir/$path/manifest.json" ] || { echo "no manifest at $path" >&2; exit 1; }
          grep -q "frame-ancestors 'self'" "$dir/headers/_headers"
          touch $out
        '';
      };
  };
}
