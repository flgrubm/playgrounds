# The e2e harness page (tests/pages), for the specs that drive a package
# through `window.harness' (docs/plan.md D72):
#
#   packages.test-harness   `index.html' and `harness.js': the real core
#                           (frame host, engine, editor) behind a small API
#                           that Playwright calls. A language repository's
#                           specs serve it beside a playgrounds directory
#                           (tests/pages/build.ts builds it; tests/prepare.ts
#                           does the same for this repository's own specs).
#
# A root module: it needs only node_modules (node-modules.nix).
{
  perSystem =
    { config, lib, ... }:
    {
      packages.test-harness = config.npmTask {
        name = "test-harness";
        sources = lib.fileset.unions [
          config.fileSets.npm
          config.fileSets.packages
          ../tests/pages
        ];
        script = "node tests/pages/build.ts $TMPDIR/harness";
        installPhase = "cp -r $TMPDIR/harness $out";
      };
    };
}
