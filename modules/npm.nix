# The npm package `code-playgrounds' (docs/plan.md D35): the framework compiled
# for a site's own npm build, which installs it from the store through
# nixpkgs' importNpmLock (`packageSourceOverrides').
#
#   packages.npm   the package directory: JavaScript and types from
#                  `tsc -p tsconfig.npm.json', the Solid components as JSX,
#                  the elements built by packages/element/build.ts (`element/`)
#                  with their types from tsconfig.npm-element.json,
#                  package.json from packages/build/npm.ts
#   checks.npm     publint on the package, and are-the-types-wrong on its
#                  tarball (the esm-only profile: the package is ESM alone)
{
  perSystem =
    { config, lib, ... }:
    let
      sources = lib.fileset.unions [
        config.fileSets.npm
        config.fileSets.packages
        ../tsconfig.npm.json
        ../tsconfig.npm-element.json
        ../LICENSE
        ../LICENSES
      ];
      build = ''
        tsc -p tsconfig.npm.json --outDir dist
        node packages/element/build.ts dist/element
        tsc -p tsconfig.npm-element.json
        node packages/build/npm.ts dist
      '';
    in
    {
      packages.npm = config.npmTask {
        name = "npm";
        inherit sources;
        script = build;
        installPhase = "cp -r dist $out";
      };

      checks.npm = config.npmTask {
        name = "npm-lint";
        inherit sources;
        script = ''
          ${build}
          export HOME=$TMPDIR
          publint dist --strict
          cd dist
          npm pack --ignore-scripts --pack-destination "$TMPDIR" > /dev/null
          attw "$TMPDIR"/code-playgrounds-*.tgz --profile esm-only --exclude-entrypoints ./solid/playground.css
        '';
      };
    };
}
