# The in-browser GHC's root file system, as GHC's own packaging script
# (testsuite/tests/ghc-api-browser/playground001.sh) lays it out, then split
# into libraries (one file each) and a pack of the rest
# (languages/haskell/rootfs.ts):
#
#   /tmp/libplayground.so   the driver, built here against the `ghc' package
#   /tmp/clib               libc, libc++ and libffi as shared objects
#   /tmp/hslib/lib          GHC's library directory and package database: the
#                           boot libraries' shared objects and `.dyn_hi'
#                           interface files, and the Hackage packages
#
# Left out: what a playground never reads. Static libraries, `.hi' files of
# the static way, profiling and debug builds, documentation, the linker's own
# scripts, Cabal, haddock and haskeline (their package entries are removed
# too), and the interface files of the `ghc' package (only a program that
# imports `GHC.*' would read them; its shared library stays, the driver is
# linked against it).
{
  lib,
  pkgs,
  toolchain,
  driver,
  split,
  hackage ? null,
}:
let
  libplayground =
    pkgs.runCommand "haskell-driver"
      {
        nativeBuildInputs = toolchain.nativeBuildInputs;
      }
      ''
        export HOME=$TMPDIR
        cp ${driver}/Playground.hs .
        wasm32-wasi-ghc -v0 -package ghc -shared -dynamic \
          -no-keep-hi-files -no-keep-o-files -O2 \
          Playground.hs -o libplayground.so
        mkdir $out
        cp libplayground.so $out/
      '';
in
pkgs.runCommand "haskell-rootfs"
  {
    nativeBuildInputs = toolchain.nativeBuildInputs ++ [
      pkgs.rsync
      pkgs.nodejs_24
    ];
  }
  ''
    libdir=$(wasm32-wasi-ghc --print-libdir)
    ghcdir=$(basename $(echo "$libdir"/wasm32-wasi-ghc-*))
    root=$PWD/root
    mkdir -p $root/tmp/hslib

    rsync -a --chmod=u+w \
      --exclude='*.hi' --exclude='*.a' --exclude='*.p_hi' --exclude='*.p_dyn_hi' \
      --exclude='*_p-*.so' --exclude='*_debug*.so' --exclude='*.copy' \
      --exclude='/doc' --exclude='/html' --exclude='/latex' \
      --exclude='*.mjs' --exclude='*.js' --exclude='*.txt' \
      --exclude="/$ghcdir/ghc-[0-9]*" \
      --exclude='*Cabal*' --exclude='*haddock*' --exclude='*haskeline*' \
      $libdir/ $root/tmp/hslib/lib/
    chmod -R u+w $root

    mkdir $root/tmp/clib
    cp ${toolchain.wasiSdk}/share/wasi-sysroot/lib/wasm32-wasi/*.so $root/tmp/clib/
    rm -f $root/tmp/clib/libsetjmp.so $root/tmp/clib/libwasi-emulated-*.so
    cp ${libplayground}/libplayground.so $root/tmp/libplayground.so

    ${lib.optionalString (hackage != null) ''
      cp ${hackage}/conf/*.conf $root/tmp/hslib/lib/package.conf.d/
      cp ${hackage}/so/*.so $root/tmp/hslib/lib/$ghcdir/
      for unit in ${hackage}/units/*; do
        cp -r $unit $root/tmp/hslib/lib/$ghcdir/$(basename $unit)
      done
      chmod -R u+w $root
    ''}

    # `system-cxx-std-lib' names the C++ library's directory in the SDK.
    sed -i 's|[^ ]*/share/wasi-sysroot/lib/wasm32-wasi|/tmp/clib|' \
      $root/tmp/hslib/lib/package.conf.d/system-cxx-std-lib-*.conf
    if grep -l /nix/store $root/tmp/hslib/lib/package.conf.d/*.conf; then
      echo "a package entry names a store path" >&2
      exit 1
    fi

    wasm32-wasi-ghc-pkg --global-package-db=$root/tmp/hslib/lib/package.conf.d recache

    node ${split} $root $out
  ''
