# The theme builder page (docs/plan.md D83):
#
#   packages.theme-builder   a static page (`index.html', `builder.js',
#                            `builder.css', `playground.css') that edits a theme
#                            preset, previews it, checks its contrast and writes
#                            its CSS. No script runs but the one file the page
#                            names, so a strict content security policy loads it.
#                            Serve it from any static host.
#
# A root module: it needs only node_modules (node-modules.nix).
{
  perSystem =
    { config, lib, ... }:
    {
      packages.theme-builder = config.npmTask {
        name = "theme-builder";
        sources = lib.fileset.unions [
          config.fileSets.npm
          config.fileSets.packages
        ];
        script = "node packages/themes/builder/build.ts $TMPDIR/builder";
        installPhase = "cp -r $TMPDIR/builder $out";
      };
    };
}
