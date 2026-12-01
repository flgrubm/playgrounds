# Hackage packages built for the in-browser GHC: the requested ones and the
# dependencies below them (closure.nix), at the versions and with the
# sources of the caller's nixpkgs, compiled by the same wasm32-wasi GHC the
# rootfs comes from. Output:
#
#   conf/<unit>.conf   the package database entries, with their paths as
#                      GHC's own libraries have them (`${pkgroot}/../lib/…')
#   units/<unit>/      the interface files (`.dyn_hi') of one package
#   so/<unit>.so       its shared library
#
# How: every package of the closure becomes a tarball of a file repository
# (`file+noindex'), so that cabal's solver picks only what the requested
# packages need, with no package index and no network. Test suites,
# benchmarks, executables and unused internal libraries are cut from each
# .cabal file first (their dependencies would otherwise have to be solvable:
# `vector' has benchmarks that need `tasty'). `allow-newer' and `installed'
# for GHC's boot libraries are ghc-wasm-meta's own (cabal.project.local).
# Template Haskell (lens uses it) runs through GHC's external interpreter in
# Node.js, so the packages are built shared.
{
  inputs,
  lib,
  pkgs,
  toolchain,
  closure,
  requested,
}:
let
  tarball =
    p:
    let
      pv = "${p.pname}-${p.version}";
    in
    ''
      mkdir deps/${pv}
      tar xzf ${p.src} -C deps/${pv} --strip-components=1
      (
        cd deps/${pv}
        chmod -R u+w .
        ${p.prepare}
        mkdir -p ../../licenses/${pv}
        cp LICEN[CS]E* ../../licenses/${pv}/ || true
        bash ${./cut-stanzas.sh} ${p.pname}.cabal
      )
      tar czf repo/${pv}.tar.gz -C deps ${pv}
    '';
  flagLines = lib.concatMapStrings (
    p:
    lib.optionalString (p.flags != [ ]) ''
      package ${p.pname}
        flags: ${
          lib.concatMapStringsSep " " (
            f:
            let
              name = lib.removePrefix "-f" f;
            in
            if lib.hasPrefix "-" name then name else "+${name}"
          ) p.flags
        }
    ''
  ) closure;
in
pkgs.stdenvNoCC.mkDerivation {
  name = "haskell-wasm-packages";
  dontUnpack = true;
  nativeBuildInputs = toolchain.nativeBuildInputs ++ [
    pkgs.gawk
    pkgs.perl
  ];

  buildPhase = ''
    runHook preBuild
    mkdir deps repo dummy
    ${lib.concatMapStringsSep "\n" tarball closure}

    cat > dummy/dummy.cabal <<EOF
    cabal-version: 3.0
    name: dummy
    version: 0
    build-type: Simple
    library
      build-depends: base, ${lib.concatStringsSep ", " requested}
      default-language: Haskell2010
    EOF
    {
      echo "packages: dummy"
      echo "active-repositories: local"
      echo "repository local"
      echo "  url: file+noindex://$PWD/repo"
      cat <<'EOF'
    ${flagLines}
    EOF
      cat ${inputs.ghc-wasm-meta}/cabal.project.local
    } > cabal.project

    export HOME=$TMPDIR CABAL_DIR=$TMPDIR/cabal
    mkdir -p $CABAL_DIR
    printf '%s\n' "jobs: $NIX_BUILD_CORES" "shared: True" "library-for-ghci: False" \
      "executable-stripping: False" "library-stripping: False" > $CABAL_DIR/config
    cabal build dummy \
      --with-compiler=wasm32-wasi-ghc --with-hc-pkg=wasm32-wasi-ghc-pkg \
      --with-hsc2hs=wasm32-wasi-hsc2hs
    runHook postBuild
  '';

  installPhase = ''
    store=$(echo $CABAL_DIR/store/ghc-*)
    ghcdir=$(basename $(echo "$(wasm32-wasi-ghc --print-libdir)"/wasm32-wasi-ghc-*))
    mkdir -p $out/conf $out/units $out/so
    for conf in $store/package.db/*.conf; do
      unit=$(basename $conf .conf)
      cp -r $store/$unit/lib $out/units/$unit
      chmod -R u+w $out/units/$unit
      mv $out/units/$unit/*.so $out/so/
      find $out/units/$unit \( -name '*.hi' -o -name '*.a' \) -delete
      # perl reads the new root from the environment: it contains `''${pkgroot}'.
      ROOT="\''${pkgroot}/../lib/$ghcdir" STORE="$store/$unit" perl -0pe '
        s#dynamic-library-dirs:\s*\S+#dynamic-library-dirs: $ENV{ROOT}#;
        s#\Q$ENV{STORE}\E/(lib|share)#$ENV{ROOT}/'$unit'#g' \
        $conf > $out/conf/$unit.conf
    done
    cp -r licenses $out/licenses
  '';
}
