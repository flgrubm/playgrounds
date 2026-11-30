# The functions that make and check a language package, for this flake and
# for any other (docs/plan.md D19, docs/protocol.md):
#
#   lib.mkLanguage pkgs { id, src, source }
#       A package directory: `src' (any derivation or path holding the
#       workers' files, the grammar and the examples) with `manifest.json'
#       written from `source' (the manifest without hashes and sizes;
#       packages/build/assemble.ts adds them and validates the result).
#   lib.checkLanguage pkgs package { diagnostic?, hover?, completion? }
#       A derivation that runs the conformance kit (packages/conformance) on
#       `package' under Node.js and fails if anything does.
#
# `flake.lib' is declared here as an attribute set that every module may add
# to (languages/*.nix add lib.mkOcamlEngine and the like).
#
# Both run plain Node.js on this repo's TypeScript (Node strips the types):
# the builder and the kit import nothing from npm, so no node_modules.
#
#   checks.echo-conformance   the kit on its own hand-written fixture
{ lib, ... }:
let
  # Only what the builder and the kit import, without tests.
  tools = lib.fileset.toSource {
    root = ../.;
    fileset =
      lib.fileset.difference
        (lib.fileset.unions [
          ../packages/protocol
          ../packages/build
          ../packages/core
          ../packages/frame/world.ts
          ../packages/conformance
        ])
        (lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name || f.name == "fixtures") ../packages);
  };

  mkLanguage =
    pkgs:
    {
      id,
      src,
      source,
    }:
    pkgs.runCommand "playground-${id}"
      {
        nativeBuildInputs = [ pkgs.nodejs_24 ];
        sourceJson = builtins.toJSON (source // { inherit id; });
        passAsFile = [ "sourceJson" ];
      }
      ''
        cp -r ${src} $out
        chmod -R u+w $out
        node ${tools}/packages/build/assemble.ts $out $sourceJsonPath
      '';

  checkLanguage =
    pkgs: package: options:
    pkgs.runCommand "check-${package.name}"
      {
        nativeBuildInputs = [ pkgs.nodejs_24 ];
        optionsJson = builtins.toJSON options;
        passAsFile = [ "optionsJson" ];
      }
      ''
        node ${tools}/packages/conformance/cli.ts ${package} $optionsJsonPath
        touch $out
      '';
in
{
  options.flake.lib = lib.mkOption {
    type = lib.types.lazyAttrsOf lib.types.raw;
    default = { };
    description = "Functions this flake offers to others, as its `lib' output.";
  };

  config.flake.lib = { inherit mkLanguage checkLanguage; };

  config.perSystem =
    { pkgs, ... }:
    let
      echoDir = ../packages/conformance/fixtures/echo;
      echo = mkLanguage pkgs {
        id = "echo";
        src = echoDir;
        source = lib.importJSON (echoDir + "/source.json");
      };
    in
    {
      checks.echo-conformance = checkLanguage pkgs echo {
        diagnostic.text = "fine\n!wrong";
        hover = {
          text = "abc";
          line = 0;
          character = 1;
          contains = "3 characters";
        };
        completion = {
          text = "";
          line = 0;
          character = 0;
          label = "shout";
        };
      };
    };
}
