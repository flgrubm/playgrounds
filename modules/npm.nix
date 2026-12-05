# The npm package `code-playgrounds' (docs/plan.md D35): the framework compiled
# for a site's own npm build, which installs it from the store through
# nixpkgs' importNpmLock (`packageSourceOverrides').
#
#   packages.npm   the package directory: JavaScript and types from
#                  `tsc -p tsconfig.npm.json', the Solid components as JSX,
#                  the elements built by packages/element/build.ts (`element/`)
#                  with their types from tsconfig.npm-element.json,
#                  package.json from packages/build/npm.ts
#   packages.npm-workers
#                  the same package name with only `protocol/' and `worker/'
#                  (D77), what a language's workers import: node_modules of a
#                  language project installs it (`lib.npmWorkersOverrides'), so
#                  a change to the element, the Solid components or the
#                  stylesheet leaves every language package as it was. Its
#                  sources are those two directories and nothing else; its
#                  JavaScript is the full package's, byte for byte
#                  (checks.language-inputs holds the line)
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
      # The workers' part (D77): the protocol layer and the worker library, the
      # only MIT OR Apache-2.0 code a language's workers import. Not the
      # protocol's fixtures and schema writer, which tsconfig.npm.json leaves
      # out of the package too.
      workersSources = lib.fileset.unions [
        config.fileSets.npm
        (lib.fileset.difference
          (lib.fileset.unions [
            ../packages/protocol
            ../packages/worker
          ])
          (
            lib.fileset.unions [
              (lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name) ../packages)
              ../packages/protocol/fixtures.ts
              ../packages/protocol/write-schemas.ts
            ]
          )
        )
        ../packages/build/npm-workers.ts
        ../tsconfig.npm.json
        ../tsconfig.npm-workers.json
        ../LICENSES/MIT.txt
        ../LICENSES/Apache-2.0.txt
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

      packages.npm-workers = config.npmTask {
        name = "npm-workers";
        sources = workersSources;
        script = ''
          tsc -p tsconfig.npm-workers.json --outDir dist
          node packages/build/npm-workers.ts dist
        '';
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
          attw "$TMPDIR"/code-playgrounds-*.tgz --profile esm-only --exclude-entrypoints ./solid/playground.css ./static.css
        '';
      };
    };
}
