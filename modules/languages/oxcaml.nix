# The OxCaml language package (languages/oxcaml, docs/plan.md D25): Jane
# Street's branch of OCaml, with modes (`local_`, `@ portable`), unboxed types
# and the rest of its extensions. It is the OCaml package's sources
# (languages/ocaml), built by OxCaml's compiler and tools.
#
#   lib.mkOxcamlEngine pkgs { libraries ? { }; }
#       The package directory built by `lib.mkLanguage', with the extra
#       libraries linked into the toplevel and visible to the language
#       server. `libraries' maps an opam package of OxCaml's or the official
#       opam repository to a version (`"*"': opam's choice); its findlib name
#       is the same. They are resolved with the toolchain (_oxcaml/toolchain.nix).
#   packages.oxcaml
#       That, with no extra library.
#   checks.oxcaml-conformance
#       The conformance kit on it, in both toplevel variants, with a
#       diagnostic, a hover and a completion.
#   checks.oxcaml-examples
#       Every example in both variants under Node, against its `.expected' file.
#
# This is import-from-derivation: the package evaluates opam's solver
# (_oxcaml/toolchain.nix), and building it compiles OxCaml's compiler and
# tools from source (nothing comes from a cache), which takes a while the
# first time. It is evaluated only for OxCaml's own outputs, and for a
# consumer that enables the language (`playgrounds.languages.oxcaml').
#
# What is built, from languages/ocaml (a dune project) with the one file
# OxCaml replaces (languages/oxcaml/lsp/lsp_toolchain.ml):
#   - the toplevel twice, as the OCaml package does: wasm_of_ocaml 6.3.2+ox
#     (`--effects=cps') and js_of_ocaml 6.3.2+ox, whole-program, with QCheck,
#     Check and the extra libraries linked in;
#   - the language server: Merlin 5.2.1-502+ox2 compiled by js_of_ocaml, with
#     the interfaces of the standard library, QCheck, Check and the extra
#     libraries embedded. Hover adds the modes Merlin infers;
#   - the toplevel worker's glue (JSON-RPC, packages/worker), the OCaml
#     package's, bundled by Vite (`packages.oxcaml-glue').
# The compiler's store path is blanked out of the output
# (remove-references-to), so that a site that serves the package does not
# carry the compiler's closure.
{
  config,
  inputs,
  lib,
  self,
  ...
}:
let
  root = ../../languages/oxcaml;
  ocamlRoot = ../../languages/ocaml;

  toolchain =
    pkgs: libraries: import ./_oxcaml/toolchain.nix { inherit inputs lib pkgs; } { inherit libraries; };

  mkOxcamlEngine =
    pkgs:
    {
      libraries ? { },
    }:
    let
      scope = toolchain pkgs libraries;
      names = lib.attrNames libraries;

      # The OCaml package's dune project, and the file OxCaml replaces.
      dune = pkgs.runCommand "oxcaml-dune-sources" { } ''
        cp -r --no-preserve=mode ${
          lib.fileset.toSource {
            root = ocamlRoot;
            fileset = lib.fileset.unions [
              (ocamlRoot + "/dune-project")
              (ocamlRoot + "/libraries.txt")
              (ocamlRoot + "/session")
              (ocamlRoot + "/check")
              (ocamlRoot + "/program")
              (ocamlRoot + "/toplevel")
              (ocamlRoot + "/toplevel-wasm")
              (ocamlRoot + "/lsp")
            ];
          }
        } $out
        install -m644 ${root}/lsp/lsp_toolchain.ml $out/lsp/lsp_toolchain.ml
      '';

      engine = pkgs.stdenv.mkDerivation {
        pname = "playground-oxcaml-engine";
        version = "0.1.0";
        src = dune;
        strictDeps = true;
        nativeBuildInputs = with scope; [
          ocaml
          ocamlfind
          dune
          js_of_ocaml-compiler
          js_of_ocaml-toplevel # jsoo_listunits
          wasm_of_ocaml-compiler
          pkgs.binaryen # wasm_of_ocaml runs its tools
          pkgs.removeReferencesTo
        ];
        buildInputs =
          with scope;
          [
            js_of_ocaml
            js_of_ocaml-toplevel
            wasm_of_ocaml-compiler
            qcheck-core
            merlin-lib
          ]
          ++ map (name: scope.${name}) names;
        postPatch = ''
          install -m644 ${
            pkgs.writeText "libraries.txt" (lib.concatMapStrings (n: "${n}\n") names)
          } libraries.txt
          substituteInPlace toplevel/dune toplevel-wasm/dune \
            --replace-fail '; @libraries@' ${lib.escapeShellArg (lib.concatStringsSep " " names)}
          substituteInPlace lsp/lsp_toolchain.ml \
            --replace-fail '@merlin_version@' ${scope.merlin-lib.version}
        '';
        DUNE_CACHE = "disabled";
        buildPhase = ''
          runHook preBuild
          export HOME=$TMPDIR
          dune build --profile release --root . \
            ./toplevel/toplevel.js ./toplevel-wasm/ocaml-wasm.js ./lsp/lsp.js
          runHook postBuild
        '';
        installPhase = ''
          runHook preInstall
          built=_build/default
          mkdir -p $out
          install -m644 $built/toplevel/toplevel.js $out/ocaml-js.js
          install -m644 $built/toplevel-wasm/ocaml-wasm.js $out/ocaml-wasm.js
          mkdir $out/ocaml-wasm.assets
          install -m644 $built/toplevel-wasm/ocaml-wasm.assets/*.wasm $out/ocaml-wasm.assets/
          install -m644 $built/lsp/lsp.js $out/lsp.js
          find $out -type f -exec remove-references-to -t ${scope.ocaml-variants} -t ${scope.oxcaml-compiler} {} +
          runHook postInstall
        '';
      };

      source = {
        id = "oxcaml";
        name = "OxCaml";
        version = scope.oxcaml-compiler.version;
        description = "OxCaml in the page: a toplevel with modes, unboxed types and effect handlers, and Merlin's types, modes, errors and completion.";
        aliases = [ "ox" ];
        extensions = [ ".ml" ];
        grammar = {
          scopeName = "source.oxcaml";
          path = "oxcaml.tmLanguage.json";
        };
        editor = {
          comments.block = [
            "(*"
            "*)"
          ];
          brackets = [
            [
              "("
              ")"
            ]
            [
              "["
              "]"
            ]
            [
              "{"
              "}"
            ]
          ];
          indentUnit = "  ";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [
              {
                runtime = "js";
                entry = "lsp.js";
                files = [ "lsp.js" ];
                policy = "wasm";
              }
            ];
          }
          {
            id = "toplevel";
            serves = [ "outputs" ];
            variants = [
              {
                runtime = "wasm";
                entry = "toplevel.js";
                files = [
                  "toplevel.js"
                  "ocaml-wasm.js"
                  "ocaml-wasm.assets/*.wasm"
                ];
                probes = [
                  "gc"
                  "exceptions"
                  "tail-calls"
                ];
                policy = "wasm";
              }
              {
                runtime = "js";
                entry = "toplevel.js";
                files = [
                  "toplevel.js"
                  "ocaml-js.js"
                ];
                policy = "eval";
              }
            ];
          }
        ];
        outputs = lib.importJSON (ocamlRoot + "/outputs.json");
        examples = [
          {
            name = "Hello, world";
            path = "examples/hello.ml";
            expected = "examples/hello.expected";
          }
          {
            name = "A local value";
            path = "examples/local.ml";
            expected = "examples/local.expected";
          }
          {
            name = "A mode error";
            path = "examples/mode-error.ml";
            expected = "examples/mode-error.expected";
            status = "error";
          }
        ];
        # The package's own code, OCaml's runtime (LGPL with its linking
        # exception), js_of_ocaml's runtime (LGPL with the same exception),
        # Merlin (MIT), QCheck (BSD-2-Clause) and the grammar (MIT).
        license = "GPL-3.0-or-later AND LGPL-2.1-only WITH OCaml-LGPL-linking-exception AND MIT AND BSD-2-Clause";
      };

      src = pkgs.runCommand "playground-oxcaml-files" { } ''
        mkdir $out
        cp -r ${engine}/. $out/
        cp ${self.packages.${pkgs.stdenv.hostPlatform.system}.oxcaml-glue}/toplevel.js $out/
        cp ${root}/oxcaml.tmLanguage.json $out/
        cp ${ocamlRoot}/LICENSE $out/LICENSE.grammar
        cp -r ${root}/examples $out/
      '';
    in
    self.lib.mkLanguage pkgs {
      id = "oxcaml";
      inherit src source;
    };
in
{
  flake.lib = { inherit mkOxcamlEngine; };
  # What flakeModules.default calls for `playgrounds.languages.oxcaml' (modules/playgrounds.nix).
  flake.playgroundEngines.oxcaml = mkOxcamlEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      oxcaml = mkOxcamlEngine pkgs { };
    in
    {
      packages = {
        inherit oxcaml;
        oxcaml-glue = config.npmTask {
          name = "oxcaml-glue";
          sources = lib.fileset.unions [
            config.fileSets.npm
            config.fileSets.packages
          ];
          files = [
            (ocamlRoot + "/build.ts")
            (ocamlRoot + "/glue.ts")
            (ocamlRoot + "/run.ts")
            (ocamlRoot + "/outputs.json")
            (root + "/toplevel.ts")
          ];
          script = "node languages/ocaml/build.ts $TMPDIR/glue languages/oxcaml/toplevel.ts";
          installPhase = "cp -r $TMPDIR/glue $out";
        };
      };

      checks = {
        oxcaml-conformance = self.lib.checkLanguage pkgs oxcaml {
          diagnostic.text = ''let x : int = "no"'';
          hover = {
            text = "let x = 1 + 2\n";
            line = 0;
            character = 4;
            contains = "int";
          };
          completion = {
            text = "let _ = List.ma";
            line = 0;
            character = 15;
            label = "map";
          };
        };

        oxcaml-examples = self.lib.checkLanguage pkgs oxcaml { };
      };
    };
}
