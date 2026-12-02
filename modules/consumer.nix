# A consuming site, built the way one would build it (docs/plan.md D35):
# tests/consumer is an Astro site with Solid, whose package-lock.json names
# the npm package `playgrounds' as `file:.playgrounds'. Its node_modules come
# from nixpkgs' importNpmLock, with that entry taken from `packages.npm'
# (`packageSourceOverrides'). The check builds the site with the Astro
# integration and the echo fixture's playgrounds, then looks at the output.
#
#   packages.consumer-site  the built site, after `astro check'; tests/consumer.spec.ts runs it in
#                           three browsers (E2E_CONSUMER, modules/e2e.nix)
#   checks.consumer         the island's static shell, the Markdown fence as
#                           <code-playground>, a precompute fence's outputs
#                           computed at build time, the CSP meta element, no
#                           style attribute and no inline script on the Markdown
#                           page, the playgrounds directory at /playgrounds/,
#                           its header rules in _headers
#
# To change the site's dependencies: link `nix build .#npm' to
# tests/consumer/.playgrounds and run `npm install' there (the lock only).
{ inputs, ... }:
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      root = ../tests/consumer;
      lockFiles = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions [
          (root + "/package.json")
          (root + "/package-lock.json")
        ];
      };
      site = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions [
          (root + "/package.json")
          (root + "/tsconfig.json")
          (root + "/astro.config.ts")
          (root + "/src")
        ];
      };
      # buildNodeModules takes no packageSourceOverrides: its npmDeps is
      # replaced by an importNpmLock that has them.
      nodeModules = pkgs.importNpmLock.buildNodeModules {
        npmRoot = lockFiles;
        nodejs = config.nodejs;
        derivationArgs = {
          npmDeps = pkgs.importNpmLock {
            npmRoot = lockFiles;
            packageSourceOverrides."node_modules/playgrounds" = config.packages.npm;
          };
          # A copy, not a link into the store, whose imports would find no
          # node_modules (the site's .npmrc says the same to npm).
          env.npm_config_install_links = "true";
        };
      };
      playgrounds = inputs.self.lib.mkPlaygrounds {
        inherit pkgs;
        packages = [ config.packages.echo ];
      };
    in
    {
      packages.consumer-site =
        pkgs.runCommand "consumer-site" { nativeBuildInputs = [ config.nodejs ]; }
          ''
            cp -r ${site} site
            chmod -R u+w site
            cd site
            # A real directory with one link per entry: Astro writes its caches into it.
            mkdir node_modules
            ln -s ${nodeModules}/node_modules/* node_modules/
            export HOME=$TMPDIR ASTRO_TELEMETRY_DISABLED=1
            # The integration's types must fit Astro's, as a site's typecheck sees them.
            PLAYGROUNDS_DIR=${playgrounds} node node_modules/astro/bin/astro.mjs check
            PLAYGROUNDS_DIR=${playgrounds} node node_modules/astro/bin/astro.mjs build
            cp -r dist $out
          '';

      checks.consumer = pkgs.runCommand "check-consumer" { } ''
        site=${config.packages.consumer-site}
        fail() { echo "consumer: $*" >&2; exit 1; }
        grep -q 'class="pg' $site/index.html || fail "no playground shell in the island's page"
        grep -q 'island' $site/index.html || fail "the island's code is not in the page"
        grep -q '<code-playground' $site/fence/index.html || fail "the fence did not become <code-playground>"
        grep -q '<template data-outputs>' $site/fence/index.html || fail "the precompute fence got no outputs at build time"
        grep -q 'content-security-policy' $site/index.html || fail "no CSP meta element"
        [ -f $site/playgrounds/frames.json ] || fail "no playgrounds directory at /playgrounds/"
        grep -q 'frame-ancestors' $site/_headers || fail "no header rules in _headers"
        # The island's page has Astro's hashed inline script and style; the Markdown page has none.
        if grep -l ' style=' $site/index.html $site/fence/index.html; then
          fail "a style attribute, which the policy refuses"
        fi
        if grep -l '<script>\|<style' $site/fence/index.html; then
          fail "an inline script or style element on the Markdown page"
        fi
        touch $out
      '';
    };
}
