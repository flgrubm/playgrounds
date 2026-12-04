# Playgrounds for a site, and the flake module other flakes use to get them
# (docs/plan.md D17, D19, D70). A root module: it needs nixpkgs and
# flake-parts only; a built-in language's engine is read from the partition
# (`engines'), when a site enables one.
#
#   lib.mkPlaygrounds pkgs { packages, base ? null, precompress ? false }
#       A directory with no base in it (D68): the frame documents, the
#       element, each package without its worker files, every worker file once
#       in blobs/, index.json and headers.json (packages/build/site.ts). With a
#       `base' (where the site serves it) it also holds headers/{_headers,
#       nginx.conf,Caddyfile} for that base; without, `playgrounds headers'
#       renders them. `precompress' adds a brotli `<file>.br' beside each file
#       a host would compress, and headers that serve them from nginx and
#       Caddy. The form `mkPlaygrounds { pkgs; … }' still works, with a
#       warning, for one release.
#   lib.checkPlaygrounds pkgs directory
#       A derivation that fails unless the directory's index is version 2,
#       lists a manifest for each package and a blob for each file, and no id
#       or alias names two packages.
#   lib.checkSite pkgs { site, base, host ? "cloudflare" }
#       A derivation that fails unless a site that holds the directory at
#       `base' serves it as `host' would (packages/build/verify.ts).
#   engines.<id> pkgs { id ? ; name ? ; aliases ? ; libraries ? ; sources ? ; … }
#       How a built-in language's package is made with arguments (modules/
#       languages/<id>.nix, partitioned). `playgroundEngines' is its old
#       name, and `lib.mk<Lang>Engine' the old functions: both stay for one
#       release.
#   flakeModules.default
#       For dendritic consumers, per system:
#         playgrounds.languages.<name> = { engine ? <name>; package ? ; enable ? ; …args };
#       `engine' names a built-in engine (several of one engine may differ in
#       their `libraries' and `id'; the id is the attribute's name unless
#       `id' says otherwise); `package' is a package from `lib.mkLanguage' or
#       a language project's flake. A language is on when `enable', `engine'
#       or `package' is set. The engines' collection arguments merge across
#       modules: `libraries', `modules', `sources' (lists concatenate,
#       attribute sets join by name), `packages' and `extensions' (lists; a
#       function of `pkgs.haskellPackages' becomes its list). So a project's
#       module can add its libraries beside a site's own.
#         playgrounds.custom.<id> = <a package>;   (the old form of `package')
#         playgrounds.base = null;      (or where the site serves them: also renders headers/)
#         playgrounds.precompress = false;
#         playgrounds.site = <a built site>;   (optional)
#         playgrounds.host = "cloudflare";
#       gives packages.playgrounds and checks.playgrounds, and with `site'
#       checks.playgrounds-site (`checkSite' at `base', "/playgrounds/" when
#       null); `playgrounds.languagePackages' is each language's package,
#       read only.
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
    fileset =
      lib.fileset.difference
        (lib.fileset.unions [
          ../packages/protocol
          ../packages/build
          ../packages/headers
          ../packages/conformance/findings.ts
          ../package.json
        ])
        (
          lib.fileset.unions [
            (lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name) ../packages)
            ../packages/headers/golden
          ]
        );
  };

  build =
    pkgs:
    {
      base ? null,
      precompress ? false,
      packages,
    }:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "playgrounds" { nativeBuildInputs = [ pkgs.nodejs_24 ]; } ''
        node ${tools}/packages/build/site.ts ${lib.optionalString precompress "--precompress"} \
          ${lib.optionalString (base != null) "--base ${lib.escapeShellArg base}"} \
          $out ${config.packages.frame} ${config.packages.element} ${lib.escapeShellArgs packages}
      ''
    );

  # `mkPlaygrounds pkgs { … }'; the old `mkPlaygrounds { pkgs; … }' still builds.
  mkPlaygrounds =
    first:
    if first ? stdenv then
      build first
    else
      lib.warn "lib.mkPlaygrounds { pkgs; … } is the old form: call lib.mkPlaygrounds pkgs { … }" (
        build first.pkgs (removeAttrs first [ "pkgs" ])
      );

  checkPlaygrounds =
    pkgs: directory:
    pkgs.runCommand "check-playgrounds" { nativeBuildInputs = [ pkgs.jq ]; } ''
      dir=${directory}
      for f in index.json headers.json element/code-playground.js; do
        [ -s "$dir/$f" ] || { echo "missing $f" >&2; exit 1; }
      done
      jq -e '.playgrounds == 2 and .blobs == "blobs/"' "$dir/index.json" >/dev/null \
        || { echo "index.json is not version 2 with blobs/" >&2; exit 1; }
      [ "$(jq '.packages | length' "$dir/index.json")" -gt 0 ] || { echo "index.json lists no package" >&2; exit 1; }
      for f in $(jq -r '.frames[]' "$dir/index.json"); do
        [ -s "$dir/$f" ] || { echo "no frame document $f" >&2; exit 1; }
      done
      for path in $(jq -r '.packages[].path' "$dir/index.json"); do
        [ -s "$dir/$path/manifest.json" ] || { echo "no manifest at $path" >&2; exit 1; }
        # Each worker file and part is a blob named by its hash and its file's extension.
        for piece in $(jq -r '[.workers[].variants[].files[] | (.parts // [.])[] | .hash] | unique[]' "$dir/$path/manifest.json"); do
          ls "$dir"/blobs/"$piece"* >/dev/null 2>&1 || { echo "no blob $piece ($path)" >&2; exit 1; }
        done
      done
      # Every id and alias names one package.
      dupes=$(jq -r '[.packages[] | .id, .aliases[]] | group_by(.)[] | select(length > 1) | .[0]' "$dir/index.json")
      [ -z "$dupes" ] || { echo "names of two packages: $dupes" >&2; exit 1; }
      touch $out
    '';

  # `checkSite pkgs { site; base; host ? "cloudflare"; }': the site, as its host serves it.
  checkSite =
    pkgs:
    {
      site,
      base,
      host ? "cloudflare",
    }:
    pkgs.runCommand "check-site" { nativeBuildInputs = [ pkgs.nodejs_24 ]; } ''
      node ${tools}/packages/build/verify.ts ${site} ${lib.escapeShellArg base} ${host}
      touch $out
    '';

  self = inputs.self;

  # The old `lib.mk<Lang>Engine' names, which now call the engines.
  oldEngineNames = {
    mkOcamlEngine = "ocaml";
    mkOxcamlEngine = "oxcaml";
    mkKokaEngine = "koka";
    mkEffektEngine = "effekt";
    mkAgdaEngine = "agda";
    mkHaskellEngine = "haskell";
    mkGleamEngine = "gleam";
    mkRustEngine = "rust";
    mkTypstEngine = "typst";
    mkLogicEngine = "logic";
    mkLinearLogicEngine = "linear-logic";
    mkModalLogicEngine = "modal-logic";
    mkLambdaEngine = "lambda";
    mkCalculusEngine = "calculus";
  };

  # What a consumer's flake imports. A `key' so that a language project's
  # module (lib.mkLanguageModule) may import it beside the site's own import.
  flakeModule = {
    key = "playgrounds/flakeModules.default";
    imports = [ perSystemModule ];
  };

  perSystemModule =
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
          enabled = lib.filterAttrs (_: l: l.enable) cfg.languages;
          identity = [
            "id"
            "name"
            "aliases"
          ];
          # The package of one entry: its own, or its engine's.
          packageOf =
            attr: l:
            let
              given = lib.getAttrs (lib.filter (n: l.${n} != null) identity) l;
              # An engine of another name than the entry is a second language by the engine's.
              engineName = if l.engine != null then l.engine else attr;
              # An engine's arguments: those set, its defaults for the rest.
              args =
                lib.filterAttrs (_: v: v != null) (
                  removeAttrs l [
                    "enable"
                    "engine"
                    "package"
                  ]
                )
                // lib.optionalAttrs (!(given ? id) && engineName != attr) { id = attr; };
            in
            if l.package != null then
              if given == { } then l.package else self.lib.renamePackage pkgs l.package ({ id = attr; } // given)
            else if self.engines ? ${engineName} then
              self.engines.${engineName} pkgs args
            else if args == { } && self.packages.${system} ? ${engineName} then
              self.packages.${system}.${engineName}
            else
              throw "playgrounds: no built-in language ${engineName}${
                lib.optionalString (args != { }) " that takes arguments"
              }";
          languagePackages = lib.mapAttrs packageOf enabled // cfg.custom;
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
              type = lib.types.nullOr lib.types.str;
              default = null;
              description = "Where the site serves the playgrounds; set, the directory also holds the header files for it. The checks of `site` use \"/playgrounds/\" when it is null.";
            };
            site = lib.mkOption {
              type = lib.types.nullOr lib.types.package;
              default = null;
              description = "A built site that holds the directory at `base`: `checks.playgrounds-site` verifies it as `host` serves it.";
            };
            host = lib.mkOption {
              type = lib.types.enum [
                "cloudflare"
                "netlify"
                "nginx"
                "caddy"
              ];
              default = "cloudflare";
              description = "The host that serves `site`.";
            };
            precompress = lib.mkOption {
              type = lib.types.bool;
              default = false;
              description = "Write a brotli `<file>.br` beside each file a host would compress, for nginx (ngx_brotli) and Caddy.";
            };
            languages = lib.mkOption {
              type = lib.types.attrsOf (
                lib.types.submodule (
                  { config, ... }:
                  {
                    freeformType = lib.types.attrsOf lib.types.raw;
                    options = {
                      enable = lib.mkOption {
                        type = lib.types.bool;
                        default = config.engine != null || config.package != null;
                        defaultText = lib.literalMD "whether `engine` or `package` is set";
                        description = "Whether the language is in the directory.";
                      };
                      engine = lib.mkOption {
                        type = lib.types.nullOr lib.types.str;
                        default = null;
                        description = "The built-in engine to build it with, when its name is not the attribute's.";
                      };
                      package = lib.mkOption {
                        type = lib.types.nullOr lib.types.package;
                        default = null;
                        description = "A package of another language, made with `lib.mkLanguage` (or a language project's).";
                      };
                      id = lib.mkOption {
                        type = lib.types.nullOr lib.types.str;
                        default = null;
                        description = "The id of the package; by default the attribute's name when `engine` differs, else the engine's.";
                      };
                      name = lib.mkOption {
                        type = lib.types.nullOr lib.types.str;
                        default = null;
                        description = "The name readers see.";
                      };
                      aliases = lib.mkOption {
                        type = list;
                        default = null;
                        description = "Other names that select it (they replace the engine's own).";
                      };
                      libraries = collectionOption "Libraries to build in (OCaml: a list; OxCaml: by name; Haskell, Agda: a list or a function of the package set).";
                      sources = collectionOption "The site's own code, by name: a file or a directory (OCaml, OxCaml, Koka, Effekt, Haskell).";
                      modules = collectionOption "The old name of `sources` (Agda: a list of libraries; Koka, Effekt: by name).";
                      packages = lib.mkOption {
                        type = lib.types.nullOr (
                          lib.types.coercedTo (lib.types.functionTo (lib.types.listOf lib.types.raw)) (
                            f: f pkgs.haskellPackages
                          ) (lib.types.listOf lib.types.raw)
                        );
                        default = null;
                        description = "The old name of `libraries` (Haskell): names, packages, or a function of `pkgs.haskellPackages`.";
                      };
                      extensions = lib.mkOption {
                        type = list;
                        default = null;
                        description = "Language extensions on by default (Haskell).";
                      };
                    };
                  }
                )
              );
              default = { };
              description = "Languages, by name: built-in engines with their arguments, or packages.";
            };
            custom = lib.mkOption {
              type = lib.types.attrsOf lib.types.package;
              default = { };
              description = "Old form of `languages.<name>.package`.";
            };
            languagePackages = lib.mkOption {
              type = lib.types.attrsOf lib.types.package;
              readOnly = true;
              default = languagePackages;
              defaultText = lib.literalMD "each enabled language's package";
              description = "What the module made of `languages`, by name.";
            };
          };
          config = lib.mkMerge [
            (lib.mkIf (languagePackages != { }) {
              packages.playgrounds = mkPlaygrounds pkgs {
                packages = lib.attrValues languagePackages;
                inherit (cfg) base precompress;
              };
              checks.playgrounds = checkPlaygrounds pkgs config.packages.playgrounds;
            })
            (lib.mkIf (languagePackages != { } && cfg.site != null) {
              checks.playgrounds-site = checkSite pkgs {
                inherit (cfg) site host;
                base = if cfg.base == null then "/playgrounds/" else cfg.base;
              };
            })
          ];
        }
      );
    };
in
{
  imports = [ inputs.flake-parts.flakeModules.flakeModules ];

  options.flake.engines = lib.mkOption {
    type = lib.types.lazyAttrsOf lib.types.raw;
    default = { };
    description = "Per language id, `pkgs: args: package`: its package built with arguments. Partitioned (flake.nix).";
  };

  config.flake = {
    lib = {
      inherit mkPlaygrounds checkPlaygrounds checkSite;
    }
    // lib.mapAttrs (
      _: id: pkgs: args:
      self.engines.${id} pkgs args
    ) oldEngineNames;
    flakeModules.default = flakeModule;
    # The old name of `engines'.
    playgroundEngines = config.flake.engines;
  };
}
