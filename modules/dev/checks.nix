# What `nix flake check' covers beyond the `treefmt' check treefmt-nix adds
# on its own and `playwright-version' (playwright.nix). Each check is also a
# target of its own: `nix build --no-link .#checks.x86_64-linux.<name>'.
#
#   unit        vitest: the logic under packages/ (*.test.ts)
#   typecheck   tsc --noEmit: strict TypeScript over the repository
#   element-size   the elements' downloads (brotli) within packages/element/size-budget.json
#   lint        biome lint, from biome.json
#   deadnix     no unused nix bindings or arguments
#   docs        docs/elements.md has a section per element, docs/styling.md its table
#   remote-license   the AGPL's SPDX header on every file of packages/remote,
#               and its LICENSE
#
# Elsewhere: claude-hooks (claude-hooks.nix), e2e (e2e.nix), consumer
# (consumer.nix), remote-vm (remote-vm.nix, needs kvm), playgrounds,
# playgrounds-nested, flake-module, flake-module-names and flake-module-merge
# (playgrounds.nix), echo-conformance (language-lib.nix), and the templates'
# own (modules/templates/<id>.nix). The languages' checks, D1's among them (no
# language name in the core, the frame or the remote), are in the languages
# repository (docs/plan.md D72).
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
        ../../schemas
        # Generated documents that tests hold equal to their source.
        ../../docs/elements.md
        ../../docs/styling.md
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

        # What a page downloads for the elements, brotli, against the ceilings
        # in packages/element/size-budget.json (docs/plan.md D69).
        element-size = config.npmTask {
          name = "element-size";
          sources = lib.fileset.unions [
            fileSets.npm
            fileSets.packages
          ];
          script = ''
            node packages/element/build.ts dist
            node packages/element/sizes.ts dist --check
          '';
        };

        lint = pkgs.runCommand "check-lint" { nativeBuildInputs = [ pkgs.biome ]; } ''
          cd ${biomeSources}
          biome lint --error-on-warnings
          touch $out
        '';

        # The reference has a section per element; api.test.ts holds its content
        # equal to packages/element/api.ts.
        docs = pkgs.runCommand "check-docs" { } ''
          fail=0
          for tag in code-playground code-playground-output code-playground-items; do
            grep -qF "## \`<$tag>\`" ${../../docs/elements.md} || { echo "docs/elements.md: no section for <$tag>"; fail=1; }
          done
          grep -qF "tokens:begin" ${../../docs/styling.md} || { echo "docs/styling.md: no token table"; fail=1; }
          [ $fail = 0 ] && touch $out
        '';

        # The AGPL's own marks on `packages/remote` (docs/plan.md D71).
        remote-license =
          let
            sources = lib.fileset.toSource {
              root = ../../.;
              fileset = ../../packages/remote;
            };
          in
          pkgs.runCommand "check-remote-license" { } ''
            cd ${sources}
            fail=0
            for f in $(find packages/remote -name '*.ts'); do
              head -2 "$f" | grep -qx '// SPDX-License-Identifier: AGPL-3.0-or-later' \
                || { echo "$f: no SPDX header"; fail=1; }
            done
            grep -q 'GNU AFFERO GENERAL PUBLIC LICENSE' packages/remote/LICENSE \
              || { echo "packages/remote/LICENSE is not the AGPL"; fail=1; }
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
