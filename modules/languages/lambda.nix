# The λ-calculus, the TypeScript template (templates/typescript): a small
# language of its own, on packages/worker's serve(), with every kind of
# output a package can give (docs/plan.md §6, step 5).
#
#   packages.lambda           the package, built by lib.mkLanguage
#   checks.lambda-conformance the conformance kit on it
{ config, lib, ... }:
let
  inherit (config.flake.lib) mkLanguage checkLanguage;
in
{
  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      dir = ../../templates/typescript;
      workers = config.npmTask {
        name = "lambda-workers";
        sources = lib.fileset.unions [
          config.fileSets.npm
          ../../packages/protocol
          ../../packages/worker
          (lib.fileset.difference dir (lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name) dir))
        ];
        script = "node templates/typescript/build.ts dist";
        installPhase = "cp -r dist $out";
      };
      lambda = mkLanguage pkgs {
        id = "lambda";
        src = workers;
        source = lib.importJSON (dir + "/source.json");
      };
    in
    {
      packages.lambda = lambda;
      checks.lambda-conformance = checkLanguage pkgs lambda {
        diagnostic.text = "\\x x";
        hover = {
          text = "(\\x. x) y";
          line = 0;
          character = 8;
          contains = "y";
        };
        completion = {
          text = "id = \\x. x;\nid";
          line = 1;
          character = 0;
          label = "id";
        };
      };
    };
}
