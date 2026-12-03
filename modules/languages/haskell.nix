# The Haskell language package (languages/haskell, docs/plan.md D15, D26, D58):
#
#   packages.haskell          the package directory: manifest.json, the worker,
#                             GHC 9.14 as WebAssembly (the GHC API, its
#                             libraries and interface files), the driver
#                             module, Shiki's Haskell grammar with its
#                             licence, the licence notes and the examples.
#                             `lib.mkHaskellEngine pkgs { packages }'.
#   lib.mkHaskellEngine pkgs { packages ? (hs: [ ]), language ? "GHC2024", extensions ? [ ] }
#                             the package with packages of your own to import,
#                             as names or as a function of
#                             `pkgs.haskellPackages': `[ "lens" ]' or
#                             `hs: [ hs.lens hs.optics ]'. An entry is also a
#                             package from any source (`hs.callCabal2nix "x"
#                             ./x { }', a flake input's) or a local cabal
#                             package, `{ name, src, dependencies ? [ ] }'
#                             (_haskell/closure.nix). Each is built, with its
#                             dependencies, at the version and from the
#                             source nixpkgs has, by the compiler below
#                             (_haskell/packages.nix).
#   packages.haskell-ghc      the native GHC of the version the page runs (the
#                             manifest's `version'), for a site's own checks
#   packages.haskell-workers  worker.js and ghc.mjs, bundled
#   checks.haskell-compile    the Compile output against that native GHC:
#                             `ghc -c -v0 -Wall', byte for byte
#   checks.haskell-local      linear-base and a local package, in a run, hover
#                             and the editor (languages/haskell/local.check.ts)
#   checks.haskell-conformance  the conformance kit on the package: diagnostics
#                             while typing, hover, completion and every example
#   checks.haskell-examples   the examples again, with the type error and other
#                             programs the kit cannot take (languages/haskell/check.ts)
#   checks.haskell-packages   a program per library in a package with `lens'
#                             and `optics' (languages/haskell/packages.check.ts)
#
# One worker serves `lsp' and `outputs': GHC's session is not reentrant, so
# requests queue, and a second worker would double the 255 MB of memory. Its
# policy is `eval': the linker (dyld.mjs) turns the driver's JavaScript
# imports into functions with `new Function'.
#
# Everything comes from one pinned compiler: GHC's WebAssembly backend at 9.14
# (ghc-wasm-meta, the input of that name; _haskell/toolchain.nix). Its library
# directory holds the boot libraries' shared objects and interface files and
# the linker's scripts (dyld.mjs, prelude.mjs, post-link.mjs); the same
# compiler builds the driver (languages/haskell/driver/Playground.hs, GHC's
# `playground001' test with more entry points), and the Hackage packages. The
# rootfs (_haskell/rootfs.nix) is these, trimmed as GHC's own packaging script
# trims them.
#
# Pinned by hash: ghc-wasm-meta's commit (flake.nix) and the WASI shim that
# dyld.mjs fetched from a CDN at run time (haskell-wasm/browser_wasi_shim,
# commit f340f01; MIT OR Apache-2.0). The shim is bundled by Vite from its
# source; it is not an npm dependency of this repository. The parts are GHC's,
# the boot libraries', wasi-libc's, libc++'s and libffi's
# (languages/haskell/LICENSES.md).
#
# To move to a newer compiler: move ghc-wasm-meta in flake.nix, then run
# `nix flake check': the driver is rebuilt against the new `ghc' package.
{
  config,
  inputs,
  lib,
  self,
  ...
}:
let
  mkHaskellEngine =
    pkgs:
    {
      packages ? (_: [ ]),
      # The default language and extensions (`[ "LambdaCase" ]`), as a cabal
      # file's default-language and default-extensions: given to every
      # compile, Run and the editor's alike (ghc-options.json). The newest
      # edition this GHC knows by default; `null` leaves GHC's own (GHC2021).
      language ? "GHC2024",
      extensions ? [ ],
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) haskell-workers;

      requested = if lib.isFunction packages then packages pkgs.haskellPackages else packages;
      toolchain = import ./_haskell/toolchain.nix { inherit inputs pkgs; };
      closure = import ./_haskell/closure.nix { inherit lib pkgs; } requested;
      hackage = lib.optionalAttrs (requested != [ ]) {
        hackage = import ./_haskell/packages.nix {
          inherit
            inputs
            lib
            pkgs
            toolchain
            ;
          closure = closure.packages;
          requested = closure.names;
        };
      };
      rootfs = import ./_haskell/rootfs.nix (
        {
          inherit lib pkgs toolchain;
          driver = ../../languages/haskell/driver;
          split = ../../languages/haskell/rootfs.ts;
        }
        // hackage
      );

      src = pkgs.runCommand "haskell-package-src" { } ''
        mkdir -p $out/examples
        cp -r ${rootfs}/. $out/
        cp ${haskell-workers}/{worker.js,ghc.mjs} $out/
        chmod -R u+w $out
        cp ${../../languages/haskell/haskell.tmLanguage.json} $out/haskell.tmLanguage.json
        cp ${../../languages/haskell/haskell.tmLanguage.LICENSE.md} $out/haskell.tmLanguage.LICENSE.md
        cp ${../../languages/haskell/LICENSES.md} $out/LICENSES.md
        cp ${self.packages.${system}.haskell-shim}/LICENSE-{MIT,APACHE} $out/
        cp ${../../languages/haskell/examples}/*.{hs,expected} $out/examples/
        ${lib.optionalString (hackage ? hackage) "cp -r ${hackage.hackage}/licenses $out/licenses"}
        cp ${
          pkgs.writeText "ghc-options.json" (
            builtins.toJSON {
              flags = map (x: "-X${x}") ((lib.optional (language != null) language) ++ extensions);
            }
          )
        } $out/ghc-options.json
      '';
    in
    config.flake.lib.mkLanguage pkgs {
      id = "haskell";
      inherit src;
      source = lib.importJSON ../../languages/haskell/source.json;
    };
in
{
  flake.lib = { inherit mkHaskellEngine; };
  # What flakeModules.default calls for `playgrounds.languages.haskell` (modules/playgrounds.nix).
  flake.playgroundEngines.haskell = mkHaskellEngine;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      toolchain = import ./_haskell/toolchain.nix { inherit inputs pkgs; };

      # A script of languages/haskell, run by Node.js on a built package.
      nodeCheck = name: script: nodeCheckWith [ ] name script;
      nodeCheckWith =
        extraInputs: name: script:
        pkgs.runCommand name
          {
            nativeBuildInputs = [ pkgs.nodejs_24 ] ++ extraInputs;
            tools = lib.fileset.toSource {
              root = ../..;
              fileset = lib.fileset.unions [
                ../../packages/protocol
                ../../packages/core
                ../../packages/conformance
                ../../packages/frame/world.ts
                (lib.fileset.fileFilter (
                  f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name
                ) ../../languages/haskell)
                ../../languages/haskell/examples
                ../../languages/haskell/compile
              ];
            };
          }
          ''
            # The kit highlights with Shiki: node_modules beside the sources.
            cp -r $tools src
            chmod -R u+w src
            ln -s ${config.packages.node-modules}/node_modules src/node_modules
            ${script}
            touch $out
          '';

      # The linker's three scripts, from the compiler's library directory.
      upstream = pkgs.runCommand "ghc-linker-scripts" { nativeBuildInputs = [ toolchain.ghcWasm ]; } ''
        mkdir $out
        for f in dyld prelude post-link; do
          cp "$(wasm32-wasi-ghc --print-libdir)/$f.mjs" $out/
        done
      '';
    in
    {
      packages = {
        haskell-shim = pkgs.fetchFromGitHub {
          owner = "haskell-wasm";
          repo = "browser_wasi_shim";
          rev = "f340f01bec8e6b630d1863a75651c6705adaf070";
          hash = "sha256-JRAVKfgI7+clUN+XUxOMOAc81lTta52MxxIVgMIqGrQ=";
        };

        haskell-workers = config.npmTask {
          name = "haskell-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name
            ) ../../languages/haskell)
          ];
          script = ''
            node languages/haskell/build.ts ${upstream} ${config.packages.haskell-shim}/src $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        haskell = self.lib.mkHaskellEngine pkgs { };

        # The native GHC of the version the page runs (the manifest's `version'):
        # a site's own checks compile with the compiler its playgrounds use.
        haskell-ghc = pkgs.haskell.compiler.ghc914;

        # The package with lens and optics: what `haskell-packages' checks.
        haskell-lens-optics = self.lib.mkHaskellEngine pkgs {
          packages = hs: [
            hs.lens
            hs.optics
          ];
        };

        # linear-base from nixpkgs and a local package: what `haskell-local' checks.
        haskell-linear = self.lib.mkHaskellEngine pkgs {
          packages = hs: [
            hs.linear-base
            {
              name = "linear-demo";
              src = ../../languages/haskell/linear-demo;
              dependencies = [ hs.linear-base ];
            }
          ];
        };
      };

      checks = {
        # The Compile output against the native compiler of the same version
        # (`haskell-ghc'): `ghc -c -v0 -Wall' on each file of languages/haskell/compile
        # as `Main.hs', with the package's default language.
        haskell-compile =
          nodeCheckWith [ config.packages.haskell-ghc toolchain.ghcWasm ] "check-haskell-compile"
            ''
              # ghc-wasm-meta's compiler is a dated snapshot of the release
              # (9.14.1.20260731): the same release is the common prefix.
              case "$(wasm32-wasi-ghc --numeric-version)" in
                "$(ghc --numeric-version)"*) ;;
                *) echo "native $(ghc --numeric-version) and WebAssembly $(wasm32-wasi-ghc --numeric-version) GHC differ" >&2; exit 1 ;;
              esac
              [ "$(ghc --numeric-version)" = "$(node -p 'require("${config.packages.haskell}/manifest.json").version')" ] || {
                echo "the manifest names another GHC" >&2; exit 1; }
              # A UTF-8 locale, as the in-browser GHC has: the quotes and bullets are Unicode.
              export LC_ALL=C.UTF-8
              mkdir expected
              for f in src/languages/haskell/compile/*.hs; do
                n=$(basename $f .hs)
                mkdir work-$n
                cp $f work-$n/Main.hs
                (cd work-$n && ghc -c -v0 -Wall -XGHC2024 Main.hs 2> ../expected/$n.expected || true)
              done
              node src/languages/haskell/compile.check.ts ${config.packages.haskell} expected
            '';

        haskell-local = nodeCheck "check-haskell-local" ''
          node src/languages/haskell/local.check.ts ${config.packages.haskell-linear}
        '';

        haskell-conformance = self.lib.checkLanguage pkgs config.packages.haskell {
          diagnostic.text = "main :: IO ()\nmain = putStrLn (1 + \"one\")\n";
          hover = {
            text = "main :: IO ()\nmain = putStrLn (show (length \"abc\"))\n";
            line = 1;
            character = 8;
            contains = "putStrLn";
          };
          completion = {
            text = "main :: IO ()\nmain = putStrL\n";
            line = 1;
            character = 14;
            label = "putStrLn";
          };
        };

        haskell-examples = nodeCheck "check-haskell-examples" ''
          node src/languages/haskell/check.ts ${config.packages.haskell} src/languages/haskell/examples
        '';

        haskell-packages = nodeCheck "check-haskell-packages" ''
          node src/languages/haskell/packages.check.ts ${config.packages.haskell-lens-optics}
        '';
      };
    };
}
