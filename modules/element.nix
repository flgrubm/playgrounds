# The custom element (packages/element, docs/plan.md D10):
#
#   packages.element   code-playground.js, one ES module with Solid, the
#                      core and the editor inside
{
  perSystem =
    { config, lib, ... }:
    {
      packages.element = config.npmTask {
        name = "element";
        sources = lib.fileset.unions [
          config.fileSets.npm
          config.fileSets.packages
        ];
        script = "node packages/element/build.ts dist";
        installPhase = "cp -r dist $out";
      };
    };
}
