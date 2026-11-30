# The sandbox frame documents (packages/frame/build.ts, docs/plan.md D6):
#
#   packages.frame   frame/wasm.<hash>.html, frame/eval.<hash>.html and
#                    frames.json (their paths and their meta and header
#                    policies)
#
# Vite bundles the frame's script, so this runs with node_modules.
{
  perSystem =
    { config, lib, ... }:
    {
      packages.frame = config.npmTask {
        name = "frame";
        sources = lib.fileset.unions [
          config.fileSets.npm
          (lib.fileset.difference ../packages/frame (
            lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name) ../packages/frame
          ))
          ../packages/protocol
        ];
        script = "node packages/frame/build.ts dist";
        installPhase = "cp -r dist $out";
      };
    };
}
