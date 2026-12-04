# The functions that make and check a language package, for this flake and
# for any other (docs/plan.md D19, docs/protocol.md):
#
#   lib.mkLanguage pkgs { id, src, source }
#       A package directory: `src' (any derivation or path holding the
#       workers' files, the grammar and the examples) with `manifest.json'
#       written from `source' (the manifest without hashes and sizes;
#       packages/build/assemble.ts adds them and validates the result). It
#       stores a file over 25 MiB (Cloudflare Workers static assets accept
#       no more) as parts of at most 24 MiB, which the host joins.
#   lib.checkLanguage pkgs package { diagnostic?, hover?, completion?, inlayHints?,
#                                    signatureHelp?, definition?, wordCompletion?, invalid? }
#       A derivation that runs the conformance kit (packages/conformance) on
#       `package' under Node.js and fails if anything does. The options are
#       the kit's (docs/guide.md, "The conformance kit").
#
#   lib.checkExercises pkgs { package, src, output ? "check", mode ? "tests" }
#       A derivation that runs a site's cells and exercises under `src' on
#       `package' in every worker variant and fails if one does not behave
#       (packages/conformance/exercises.ts, docs/plan.md D60, D67, docs/guide.md).
#       `output' is the output that answers an exercise's tests; `mode' is
#       "tests" (the template fails every check, the solution passes them) or
#       "gaps" (no tests file: the template runs, the solution runs clean).
#
# `flake.lib' is declared here as an attribute set that every module may add
# to (modules/engine-lib.nix and modules/playgrounds.nix add to it).
#
# Both run Node.js on this repo's TypeScript (Node strips the types). The
# builder imports nothing from npm; the kit highlights each example with the
# grammar under Shiki's JavaScript regex engine, as pages do, so it runs with
# this flake's node_modules beside it.
#
#   checks.echo-conformance   the kit on its own hand-written fixture
{ lib, withSystem, ... }:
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
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "check-${package.name}"
        {
          nativeBuildInputs = [ pkgs.nodejs_24 ];
          optionsJson = builtins.toJSON options;
          passAsFile = [ "optionsJson" ];
        }
        ''
          # ES modules find packages beside them, not through NODE_PATH.
          cp -r ${tools} kit
          chmod -R u+w kit
          ln -s ${config.packages.node-modules}/node_modules kit/node_modules
          node kit/packages/conformance/cli.ts ${package} $optionsJsonPath
          touch $out
        ''
    );

  checkExercises =
    pkgs:
    {
      package,
      src,
      output ? "check",
      mode ? "tests",
    }:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "check-exercises-${package.name}" { nativeBuildInputs = [ pkgs.nodejs_24 ]; } ''
        cp -r ${tools} kit
        chmod -R u+w kit
        ln -s ${config.packages.node-modules}/node_modules kit/node_modules
        node kit/packages/conformance/exercises.ts ${package} ${src} --output ${lib.escapeShellArg output} --mode ${lib.escapeShellArg mode}
        touch $out
      ''
    );
in
{
  options.flake.lib = lib.mkOption {
    type = lib.types.lazyAttrsOf lib.types.raw;
    default = { };
    description = "Functions this flake offers to others, as its `lib' output.";
  };

  config.flake.lib = { inherit mkLanguage checkLanguage checkExercises; };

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
        invalid.text = "fine\n!wrong";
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
        inlayHints = {
          text = "the keys";
          contains = ": 8";
        };
        signatureHelp = {
          text = "echo(";
          line = 0;
          character = 5;
          contains = "echo(text)";
        };
        definition = {
          text = "a\nb";
          line = 1;
          character = 0;
          target.line = 0;
        };
        wordCompletion = {
          text = "echo-ba";
          line = 0;
          character = 7;
          label = "echo-back";
        };
      };
    };
}
