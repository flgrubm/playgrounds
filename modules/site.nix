# The repository's own site (site/, docs/plan.md D36): an Astro site built
# the way a consuming one is (modules/consumer.nix), with every language's
# examples as playgrounds, the guide and the protocol.
#
#   packages.site   the built site, with the playgrounds at /playgrounds/ and
#                   the headers for Cloudflare or Netlify in _headers
#   checks.site     a page per language, the guide and the protocol, the
#                   strict policy and the frames' rules in _headers, no
#                   inline script, style element or style attribute
#
# To change the site's dependencies: link `nix build .#npm' to
# site/.playgrounds and run `npm install' there (the lock only).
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
      root = ../site;
      lockFiles = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions [
          (root + "/package.json")
          (root + "/package-lock.json")
        ];
      };
      # The site, and the docs its pages import from beside it.
      sources = lib.fileset.toSource {
        root = ../.;
        fileset = lib.fileset.unions [
          (root + "/package.json")
          (root + "/astro.config.ts")
          (root + "/src")
          (root + "/public")
          ../docs/guide.md
          ../docs/protocol.md
        ];
      };
      nodeModules = pkgs.importNpmLock.buildNodeModules {
        npmRoot = lockFiles;
        nodejs = config.nodejs;
        derivationArgs = {
          npmDeps = pkgs.importNpmLock {
            npmRoot = lockFiles;
            packageSourceOverrides."node_modules/playgrounds" = config.packages.npm;
          };
          env.npm_config_install_links = "true";
        };
      };
      # Every language; not the templates or the test packages.
      languages = [
        "ocaml"
        "oxcaml"
        "koka"
        "effekt"
        "haskell"
        "javascript"
        "typescript"
        "python"
        "lua"
        "prolog"
        "rocq"
        "agda"
        "rust"
        "sml"
        "gleam"
        "typst"
        "logic"
        "linear-logic"
        "modal-logic"
        "lambda"
        "calculus"
        "sql"
        "scheme"
      ];
      playgrounds = inputs.self.lib.mkPlaygrounds {
        inherit pkgs;
        packages = map (id: config.packages.${id}) languages;
      };
    in
    {
      packages.site = pkgs.runCommand "playgrounds-site" { nativeBuildInputs = [ config.nodejs ]; } ''
        cp -r ${sources} src
        chmod -R u+w src
        cd src/site
        # A real directory with one link per entry: Astro writes its caches into it.
        mkdir node_modules
        ln -s ${nodeModules}/node_modules/* node_modules/
        export HOME=$TMPDIR ASTRO_TELEMETRY_DISABLED=1
        PLAYGROUNDS_DIR=${playgrounds} node node_modules/astro/bin/astro.mjs build
        cp -r dist $out
      '';

      checks.site = pkgs.runCommand "check-site" { } ''
        site=${config.packages.site}
        fail() { echo "site: $*" >&2; exit 1; }
        for id in ${lib.escapeShellArgs languages}; do
          grep -q "<code-playground language=\"$id\"" $site/languages/$id/index.html \
            || fail "no playground on /languages/$id/"
        done
        grep -q '<code-playground' $site/index.html || fail "no playground on the home page"
        grep -q 'Adding a language' $site/guide/index.html || fail "no guide"
        grep -q '<h1' $site/protocol/index.html || fail "no protocol"
        grep -q "default-src 'none'" $site/_headers || fail "no page policy in _headers"
        grep -q 'frame-ancestors' $site/_headers || fail "no frame rules in _headers"
        if grep -l '<script>\|<style\| style=' $site/index.html $site/languages/*/index.html; then
          fail "an inline script, style element or style attribute, which the policy refuses"
        fi
        touch $out
      '';
    };
}
