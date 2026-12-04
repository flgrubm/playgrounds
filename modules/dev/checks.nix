# What `nix flake check' covers beyond the `treefmt' check treefmt-nix adds
# on its own and `playwright-version' (playwright.nix). Each check is also a
# target of its own: `nix build --no-link .#checks.x86_64-linux.<name>'.
#
#   unit        vitest: the logic under packages/ and languages/ (*.test.ts)
#   typecheck   tsc --noEmit: strict TypeScript over the repository
#   lint        biome lint, from biome.json
#   deadnix     no unused nix bindings or arguments
#   docs        every language under languages/ is in README.md's table
#               (`nix build .#<id>`) and in docs/guide.md's table of routes,
#               the two lists that drift when a language is added
#
# Elsewhere: claude-hooks (claude-hooks.nix), e2e (e2e.nix), consumer
# (consumer.nix), site (site.nix), playgrounds, playgrounds-nested,
# flake-module and flake-module-merge (playgrounds.nix), echo-conformance
# (language-lib.nix), and each language's own (modules/languages/<id>.nix).
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      inherit (config) fileSets;

      nixSources = lib.fileset.toSource {
        root = ../../.;
        fileset = lib.fileset.fileFilter (file: file.hasExt "nix") ../../.;
      };

      # Biome enables a rule domain when package.json depends on its library,
      # so the manifest comes along; only the files Biome reads otherwise.
      biomeSources = lib.fileset.toSource {
        root = ../../.;
        fileset = lib.fileset.unions [
          ../../biome.json
          ../../package.json
          (lib.fileset.fileFilter (
            f:
            lib.any f.hasExt [
              "ts"
              "tsx"
              "css"
              "json"
              "jsonc"
            ]
          ) ../../.)
        ];
      };

      # Everything TypeScript reads: the sources with their tests, and the
      # JSON Schemas a test holds equal to the protocol's.
      typescriptSources = lib.fileset.unions [
        fileSets.npm
        ../../packages
        # The TypeScript and JSON of the language packages, not their OCaml.
        (lib.fileset.fileFilter (f: f.hasExt "ts" || f.hasExt "json") ../../languages)
        ../../schemas
        ../../tests
        ../../vitest.config.ts
        ../../playwright.config.ts
      ];
    in
    {
      checks = {
        unit = config.npmTask {
          name = "unit";
          script = ''
            export HOME=$TMPDIR
            npm test
          '';
          sources = typescriptSources;
        };

        typecheck = config.npmTask {
          name = "typecheck";
          script = "npm run typecheck";
          sources = typescriptSources;
        };

        lint = pkgs.runCommand "check-lint" { nativeBuildInputs = [ pkgs.biome ]; } ''
          cd ${biomeSources}
          biome lint --error-on-warnings
          touch $out
        '';

        docs =
          let
            ids = lib.attrNames (
              lib.filterAttrs (_: type: type == "directory") (builtins.readDir ../../languages)
            );
          in
          pkgs.runCommand "check-docs" { } ''
            fail=0
            for id in ${lib.escapeShellArgs ids}; do
              grep -qF ".#$id" ${../../README.md} || { echo "README.md: no row for $id (nix build .#$id)"; fail=1; }
              grep -qF "\`$id\`" ${../../docs/guide.md} || { echo "docs/guide.md: $id not in the table of routes"; fail=1; }
            done
            [ $fail = 0 ] && touch $out
          '';

        deadnix = pkgs.runCommand "check-deadnix" { nativeBuildInputs = [ pkgs.deadnix ]; } ''
          cd ${nixSources}
          deadnix --fail .
          touch $out
        '';
      };
    };
}
