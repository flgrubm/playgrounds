# The npm package `playgrounds' (docs/plan.md D35): the framework compiled
# for a site's own npm build, which installs it from the store through
# nixpkgs' importNpmLock (`packageSourceOverrides').
#
#   packages.npm   the package directory: JavaScript and types from
#                  `tsc -p tsconfig.npm.json', the Solid components as JSX,
#                  the elements built by packages/element/build.ts (`element/`),
#                  package.json from packages/build/npm.ts
{
  perSystem =
    { config, lib, ... }:
    {
      packages.npm = config.npmTask {
        name = "npm";
        sources = lib.fileset.unions [
          config.fileSets.npm
          config.fileSets.packages
          ../tsconfig.npm.json
          ../LICENSE
        ];
        script = ''
          tsc -p tsconfig.npm.json --outDir dist
          node packages/element/build.ts dist/element
          node packages/build/npm.ts dist
        '';
        installPhase = "cp -r dist $out";
      };
    };
}
