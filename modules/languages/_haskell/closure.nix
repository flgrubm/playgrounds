# The Haskell packages a playground adds to GHC's boot libraries, as nixpkgs'
# `haskellPackages' has them: the requested packages and, below them, their
# library dependencies (`propagatedBuildInputs'), each as
# `{ pname, version, src, prepare, flags }'. GHC's own libraries are `null'
# in that set and so left out. `prepare' is the package's `prePatch',
# `patches' and `postPatch' as one shell script (the revised .cabal file that
# nixpkgs applies is in the first), run in the unpacked sources; `flags' are
# the `-f' flags nixpkgs configures it with.
{ lib, pkgs }:
requested:
let
  hs = pkgs.haskellPackages;
  # A name, or a package of any package set.
  resolve =
    p:
    if builtins.isString p then
      hs.${p} or (throw "mkHaskellEngine: haskellPackages has no package `${p}'")
    else
      p;
  isReal = p: p != null && p ? pname;
  deps = p: builtins.filter isReal (p.drvAttrs.propagatedBuildInputs or [ ]);
  closure = lib.genericClosure {
    startSet = map (p: {
      key = p.name;
      pkg = p;
    }) (builtins.filter isReal (map resolve requested));
    operator =
      x:
      map (p: {
        key = p.name;
        pkg = p;
      }) (deps x.pkg);
  };
  describe =
    p:
    let
      a = p.drvAttrs;
    in
    {
      inherit (p) pname version src;
      prepare = lib.concatStringsSep "\n" (
        [ (a.prePatch or "") ]
        ++ map (patch: "patch -p1 < ${patch}") (a.patches or [ ])
        ++ [ (a.postPatch or "") ]
      );
      flags = builtins.filter (f: lib.hasPrefix "-f" f) (a.configureFlags or [ ]);
    };
in
map (x: describe x.pkg) closure
