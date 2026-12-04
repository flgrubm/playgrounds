# The OxCaml language package (languages/oxcaml, docs/plan.md D25): Jane
# Street's branch of OCaml, with modes (`local_`, `@ portable`), unboxed types
# and the rest of its extensions. It is the OCaml package's sources
# (languages/ocaml), built by OxCaml's compiler and tools.
#
#   lib.mkOxcamlEngine pkgs { libraries ? { }; sources ? { }; }
#       The package directory built by `lib.mkLanguage', with the extra
#       libraries linked into the toplevel and visible to the language
#       server. `libraries' maps an opam package of OxCaml's or the official
#       opam repository to a version (`"*"': opam's choice); its findlib name
#       is the same. They are resolved with the toolchain (_oxcaml/toolchain.nix).
#       `sources' maps a dune library's name to its directory (a `dune' file
#       with `(library (name <name>))' and its modules), for a library with no
#       opam package: it is copied into the engine's dune project at
#       vendor/<name>, built by the same compiler, linked like the others, and
#       its interfaces exported to the toplevel and packed for Merlin. It may
#       use the standard library and `libraries'.
#   packages.oxcaml
#       That, with no extra library.
#   checks.oxcaml-sources
#       A package with a local dune library (fixtures/greeting): a program
#       that calls it runs, and Merlin knows its types (sources.check.ts).
#   checks.oxcaml-conformance
#       The conformance kit on it, in both toplevel variants, with a
#       diagnostic, a hover and a completion.
#   checks.oxcaml-examples
#       Every example in both variants under Node, against its `.expected' file.
#   checks.oxcaml-structure
#       A document runs as the structures of a compiled file (structure.check.ts).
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
#     Check and the extra libraries linked in. The worker's glue asks it to
#     run a document as the structures of a compiled file, as OxCaml infers
#     modes across a structure;
#   - the language server: Merlin 5.2.1-502+ox2 compiled by js_of_ocaml, with
#     the interfaces of the standard library, QCheck, Check and the extra
#     libraries in packs, `cmis/*.bin', which the OCaml package's loader
#     (lsp.js) puts into Merlin's file system. Hover adds the modes Merlin
#     infers;
#   - the workers' glue (the toplevel's JSON-RPC, packages/worker, and the
#     language server's loader), the OCaml package's, bundled by Vite
#     (`packages.oxcaml-glue').
# The compiler's store path is blanked out of the output
# (remove-references-to), so that a site that serves the package does not
# carry the compiler's closure.
{
  inputs,
  lib,
  self,
  ...
}:
let
  root = ../../languages/oxcaml;
  ocamlRoot = ../../languages/ocaml;

  toolchain =
    pkgs: libraries: import ./_oxcaml/toolchain.nix { inherit inputs pkgs; } { inherit libraries; };

  mkOxcamlEngine =
    pkgs:
    {
      libraries ? { },
      sources ? { },
    }:
    let
      scope = toolchain pkgs libraries;
      names = lib.attrNames libraries;
      locals = lib.attrNames sources;
      # Each local library's compiled interfaces, in the build tree.
      objs = name: "../vendor/${name}/.${name}.objs/byte";
      # A unit's name is its interface's file name, capitalised.
      localUnitsRule = pkgs.writeText "local-units.dune" ''

        (rule
         (target local-units.txt)
         (deps ${lib.concatMapStringsSep " " (n: "(glob_files ${objs n}/*.cmi)") locals})
         (action
          (with-stdout-to
           %{target}
           (run bash -c "for f in ${
             lib.concatMapStringsSep " " (n: "${objs n}/*.cmi") locals
           }; do b=$(basename $f .cmi); echo ''${b^}; done"))))
      '';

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
          pkgs.nodejs_24 # lsp/pack.ts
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
            --replace-fail '; @libraries@' ${lib.escapeShellArg (lib.concatStringsSep " " (names ++ locals))}
          ${lib.concatStrings (
            lib.mapAttrsToList (name: path: ''
              mkdir -p vendor
              cp -r --no-preserve=mode ${path} vendor/${name}
            '') sources
          )}
          ${lib.optionalString (locals != [ ]) ''
            # The local libraries' units, exported by the toplevel beside the
            # findlib ones; their interfaces, embedded for Merlin.
            cat ${localUnitsRule} >> toplevel/dune
            substituteInPlace toplevel/dune \
              --replace-fail '(cat %{dep:units.txt})' '(cat %{dep:units.txt}) (cat %{dep:local-units.txt})'
            substituteInPlace lsp/dune \
              --replace-fail '(glob_files ../check/.check.objs/byte/*.{cmi,cmti}))' '(glob_files ../check/.check.objs/byte/*.{cmi,cmti}) ${
                lib.concatMapStringsSep " " (n: "(glob_files ${objs n}/*.{cmi,cmti,cmt})") locals
              })' \
              --replace-fail '  (run' '  (setenv EMBED_LOCAL "${
                lib.concatMapStringsSep " " objs locals
              }" (run' \
              --replace-fail '   cmis)))' '   cmis))))'
          ''}
          substituteInPlace lsp/lsp_toolchain.ml \
            --replace-fail '@merlin_version@' ${scope.merlin-lib.version}
        '';
        DUNE_CACHE = "disabled";
        buildPhase = ''
          runHook preBuild
          export HOME=$TMPDIR
          dune build --profile release --root . \
            ./toplevel/toplevel.js ./toplevel-wasm/ocaml-wasm.js ./lsp/merlin.js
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
          install -m644 $built/lsp/merlin.js $out/merlin.js
          cp -r $built/lsp/cmis $out/cmis
          chmod -R u+w $out/cmis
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
          wordChars = "'";
        };
        # A hidden setup or prelude ends with `;;` on a line of its own: a hidden definition
        # and the reader's first expression are then two phrases, not one (D67).
        document.terminator = ";;";
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [
              {
                runtime = "js";
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "merlin.js"
                  "cmis/*.bin"
                ];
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
            name = "Modes from a later use";
            path = "examples/later-use.ml";
            expected = "examples/later-use.expected";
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
        cp ${self.packages.${pkgs.stdenv.hostPlatform.system}.oxcaml-glue}/{toplevel,lsp}.js $out/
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
      # sources.check.ts, structure.check.ts and what they import: the kit's own
      # sources, no npm.
      checkSources = lib.fileset.toSource {
        root = ../..;
        fileset =
          lib.fileset.difference
            (lib.fileset.unions [
              ../../packages/protocol
              ../../packages/core
              ../../packages/frame/world.ts
              ../../packages/conformance
              (root + "/sources.check.ts")
              (root + "/structure.check.ts")
              (ocamlRoot + "/harness.ts")
            ])
            (
              lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name || f.name == "fixtures") ../../packages
            );
      };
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
            (ocamlRoot + "/lsp.ts")
            (ocamlRoot + "/lsp/pack.ts")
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

        # A document runs as the structures of a compiled file: modes that
        # follow from a later use, directives, a final expression, errors.
        oxcaml-structure =
          pkgs.runCommand "check-oxcaml-structure" { nativeBuildInputs = [ config.nodejs ]; }
            ''
              node ${checkSources}/languages/oxcaml/structure.check.ts ${oxcaml}
              touch $out
            '';

        # A local dune library (`sources'): a program that uses it runs, and
        # Merlin knows it, in both toplevel variants.
        oxcaml-sources =
          pkgs.runCommand "check-oxcaml-sources" { nativeBuildInputs = [ config.nodejs ]; }
            ''
              node ${checkSources}/languages/oxcaml/sources.check.ts ${
                mkOxcamlEngine pkgs { sources.greeting = root + "/fixtures/greeting"; }
              }
              touch $out
            '';
      };
    };
}
