# A consuming site, built the way one would build it (docs/plan.md D35):
# tests/consumer is an Astro site with Solid, whose package-lock.json names
# the npm package `code-playgrounds' as `file:.playgrounds'. Its node_modules come
# from nixpkgs' importNpmLock, with that entry taken from `packages.npm'
# (`packageSourceOverrides'). The check builds the site with the Astro
# integration and the echo fixture's playgrounds, then looks at the output.
#
#   packages.consumer-site  the built site, after `astro check'; tests/consumer.spec.ts runs it in
#                           three browsers (E2E_CONSUMER, modules/dev/e2e.nix)
#   checks.consumer         the island's static shell, the Markdown fence as
#                           <paidia-playground>, a precompute fence's outputs
#                           computed at build time, the CSP meta element, no
#                           style attribute and no inline script on the Markdown
#                           page, the playgrounds directory at /playgrounds/,
#                           its header rules in _headers
#   checks.consumer-playgrounds-site
#                           `lib.checkSite` on the output (D68)
#
#   packages.frameworks-site, checks.frameworks (D87)
#                           tests/consumers/vite: the React and Preact wrappers on a
#                           server-rendered, hydrated page (its lock is made like the
#                           Astro site's); tests/frameworks.spec.ts runs it (E2E_FRAMEWORKS)
#
# To change the site's dependencies: link `nix build .#npm' to
# tests/consumer/.playgrounds and run `npm install' there (the lock only).
{ self, ... }:
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      root = ../../tests/consumer;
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
      nodeModules = self.lib.mkNodeModules pkgs { npmRoot = lockFiles; };

      frameworksRoot = ../../tests/consumers/vite;
      frameworksModules = self.lib.mkNodeModules pkgs {
        npmRoot = lib.fileset.toSource {
          root = frameworksRoot;
          fileset = lib.fileset.unions [
            (frameworksRoot + "/package.json")
            (frameworksRoot + "/package-lock.json")
          ];
        };
      };
      frameworksSite = lib.fileset.toSource {
        root = frameworksRoot;
        fileset = lib.fileset.unions [
          (frameworksRoot + "/package.json")
          (frameworksRoot + "/tsconfig.json")
          (frameworksRoot + "/build.ts")
          (frameworksRoot + "/src")
        ];
      };
      playgrounds = self.lib.mkPlaygrounds pkgs {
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

      # The site, as Cloudflare would serve it: the frames' policies, the meta policy's sources.
      checks.consumer-playgrounds-site = self.lib.checkSite pkgs {
        site = config.packages.consumer-site;
        base = "/playgrounds/";
      };

      checks.consumer = pkgs.runCommand "check-consumer" { } ''
        site=${config.packages.consumer-site}
        fail() { echo "consumer: $*" >&2; exit 1; }
        grep -q 'class="pg' $site/index.html || fail "no playground shell in the island's page"
        grep -q 'island' $site/index.html || fail "the island's code is not in the page"
        grep -q '<paidia-playground' $site/fence/index.html || fail "the fence did not become <paidia-playground>"
        grep -q '<template data-outputs>' $site/fence/index.html || fail "the precompute fence got no outputs at build time"
        grep -q 'content-security-policy' $site/index.html || fail "no CSP meta element"
        [ -f $site/playgrounds/index.json ] || fail "no playgrounds directory at /playgrounds/"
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

      # The React and Preact wrappers (D87), as a project uses them: a Vite build whose pages Node
      # renders on the server. Next.js is not used: see D87 for why. tests/frameworks.spec.ts runs
      # the pages (E2E_FRAMEWORKS).
      packages.frameworks-site =
        pkgs.runCommand "frameworks-site" { nativeBuildInputs = [ config.nodejs ]; }
          ''
            cp -r ${frameworksSite} site
            chmod -R u+w site
            cd site
            mkdir node_modules
            ln -s ${frameworksModules}/node_modules/* node_modules/
            export HOME=$TMPDIR
            # The wrappers' types, as a site's type check sees them.
            node node_modules/typescript/bin/tsc -p tsconfig.json
            PLAYGROUNDS_DIR=${playgrounds} node build.ts $out
          '';

      checks.frameworks = pkgs.runCommand "check-frameworks" { } ''
        site=${config.packages.frameworks-site}
        fail() { echo "frameworks: $*" >&2; exit 1; }
        for page in react preact; do
          html=$site/$page/index.html
          grep -q '<paidia-playground ' $html || fail "$page: no element in the server's HTML"
          grep -q 'language-echo' $html || fail "$page: the code is not in the server's HTML"
          grep -q '<template data-setup' $html || fail "$page: the setup is not a template child"
          grep -qi 'content-security-policy' $html || fail "$page: no policy"
          if grep -q ' style=' $html; then fail "$page: a style attribute, which the policy refuses"; fi
        done
        [ -f $site/playgrounds/index.json ] || fail "no playgrounds directory"
        touch $out
      '';
    };
}
