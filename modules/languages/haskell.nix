# The Haskell language package (languages/haskell, docs/plan.md D15, D26):
#
#   packages.haskell          the package directory: manifest.json, the worker,
#                             GHC 9.14 as WebAssembly (the GHC API, its
#                             libraries and interface files), the driver
#                             module, Shiki's Haskell grammar with its
#                             licence, the licence notes and the examples.
#                             `lib.mkHaskellEngine pkgs { }`.
#   packages.haskell-rootfs   the published root file system, unpacked and split
#                             into libraries (one file each) and a pack of the
#                             rest (languages/haskell/rootfs.ts)
#   packages.haskell-workers  worker.js and ghc.mjs, bundled
#   checks.haskell-conformance  the conformance kit on the package: diagnostics
#                             while typing and every example
#   checks.haskell-examples   the examples again, with the type error and other
#                             programs the kit cannot take (languages/haskell/check.ts)
#
# One worker serves `lsp` and `outputs`: GHC's session is not reentrant, so
# requests queue, and a second worker would double the 255 MB of memory. Its
# policy is `eval`: the linker (dyld.mjs) turns the driver's JavaScript
# imports into functions with `new Function'.
#
# Pinned by hash: the files of the published build (GHC 9.14 snapshot of
# 2025-10-31, as the GHC API in WebAssembly and a 41 kB driver module, on the
# gh-pages branch of haskell-wasm/ghc-in-browser at commit c57d8b6), and the
# WASI shim that dyld.mjs fetched from a CDN at run time
# (haskell-wasm/browser_wasi_shim, commit f340f01, the last before that build;
# MIT OR Apache-2.0). The shim is bundled by Vite from its source; it is not
# an npm dependency of this repository. The repository of the build has no
# licence file; the parts are GHC's, the boot libraries', wasi-libc's, libc++'s
# and libffi's (languages/haskell/LICENSES.md).
#
# The driver is not rebuilt: it is tied by ABI to exactly that GHC snapshot,
# which needs ghc-wasm-meta's matching toolchain. So there is no hover (it
# needs the typechecked tree at a position), only diagnostics from a
# typecheck-only call (`-fno-code') of the same driver. Open question: pin
# the toolchain and rebuild the driver with a hover entry.
#
# To move to a newer build: change the rev and hashes below and the shim's.
{
  config,
  lib,
  self,
  ...
}:
let
  buildRev = "c57d8b6e37737d662aed05cab88f867918307053";

  mkHaskellEngine =
    pkgs:
    { }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) haskell-rootfs haskell-workers;

      src = pkgs.runCommand "haskell-package-src" { } ''
        mkdir -p $out/examples
        cp -r ${haskell-rootfs}/. $out/
        cp ${haskell-workers}/{worker.js,ghc.mjs} $out/
        chmod -R u+w $out
        cp ${../../languages/haskell/haskell.tmLanguage.json} $out/haskell.tmLanguage.json
        cp ${../../languages/haskell/haskell.tmLanguage.LICENSE.md} $out/haskell.tmLanguage.LICENSE.md
        cp ${../../languages/haskell/LICENSES.md} $out/LICENSES.md
        cp ${self.packages.${system}.haskell-shim}/LICENSE-{MIT,APACHE} $out/
        cp ${../../languages/haskell/examples}/*.{hs,expected} $out/examples/
      '';
    in
    config.flake.lib.mkLanguage pkgs {
      id = "haskell";
      inherit src;
      source = lib.importJSON ../../languages/haskell/source.json // {
        # GHC's own library: one 128 MiB module, over the 25 MiB that Cloudflare Workers static
        # assets accept (packages/build/assemble.ts). Not split yet.
        oversize = [ "so/libHSghc-9.14.0.20251031-inplace-ghc9.14.0.20251031.so" ];
      };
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
      upstream = pkgs.linkFarm "ghc-in-browser-${builtins.substring 0 7 buildRev}" (
        lib.mapAttrsToList
          (name: sha256: {
            inherit name;
            path = pkgs.fetchurl {
              url = "https://raw.githubusercontent.com/haskell-wasm/ghc-in-browser/${buildRev}/${name}";
              inherit sha256;
            };
          })
          {
            "dyld.mjs" = "f84b006738629bd222cb79f30b3995e0a82a63bada0a0fac6a9964e6096fdc5c";
            "prelude.mjs" = "6858d915bc1850264ffe558aef9da2e3a0e569416439ee7dcf19932befd550e3";
            "post-link.mjs" = "7189504ba5946eaaafd0154b95b220e8acd851865e59c32766029d63a64a7d2f";
          }
      );

      rootfsArchive = pkgs.fetchurl {
        url = "https://raw.githubusercontent.com/haskell-wasm/ghc-in-browser/${buildRev}/rootfs.tar.zst";
        sha256 = "35f68f56fdb72111f150ba05ad31efed2f6fc77ee7026fb4b197ae7901a67adf";
      };
    in
    {
      packages = {
        haskell-shim = pkgs.fetchFromGitHub {
          owner = "haskell-wasm";
          repo = "browser_wasi_shim";
          rev = "f340f01bec8e6b630d1863a75651c6705adaf070";
          hash = "sha256-JRAVKfgI7+clUN+XUxOMOAc81lTta52MxxIVgMIqGrQ=";
        };

        haskell-rootfs =
          pkgs.runCommand "haskell-rootfs"
            {
              nativeBuildInputs = [
                pkgs.zstd
                pkgs.gnutar
                config.nodejs
              ];
            }
            ''
              mkdir root
              zstd -dc ${rootfsArchive} | tar -x --no-same-owner -C root
              node ${../../languages/haskell/rootfs.ts} root $out
            '';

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
      };

      checks = {
        haskell-conformance = self.lib.checkLanguage pkgs config.packages.haskell {
          diagnostic.text = "main :: IO ()\nmain = putStrLn (1 + \"one\")\n";
        };

        haskell-examples =
          pkgs.runCommand "check-haskell-examples"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              tools = lib.fileset.toSource {
                root = ../..;
                fileset = lib.fileset.unions [
                  ../../packages/protocol
                  ../../packages/core
                  ../../packages/conformance
                  ../../packages/frame/world.ts
                  ../../languages/haskell/check.ts
                  ../../languages/haskell/examples
                ];
              };
            }
            ''
              # The kit highlights with Shiki: node_modules beside the sources.
              cp -r $tools src
              chmod -R u+w src
              ln -s ${config.packages.node-modules}/node_modules src/node_modules
              node src/languages/haskell/check.ts ${config.packages.haskell} src/languages/haskell/examples
              touch $out
            '';
      };
    };
}
