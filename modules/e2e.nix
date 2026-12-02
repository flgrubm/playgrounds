# The browser tests (tests/*.spec.ts) in Chromium, Firefox and WebKit from
# nixpkgs (playwright.nix):
#
#   checks.e2e         tests/prepare.ts builds the frames, the test packages,
#                      the built language packages and the harness page;
#                      Playwright serves them twice (full headers, none) and
#                      checks that a package runs contained, that a hostile
#                      one cannot get out, the editor, and each language
#                      package that is built in.
#   packages.e2e-packages
#                      The built language packages the tests use, one
#                      directory each (PLAYGROUND_PACKAGES for prepare.ts).
#
# The dev shell's `e2e' runs the same against .cache/e2e; it builds the
# language packages first (a minute, once), unless PLAYGROUND_PACKAGES is set.
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      playwrightEnv = {
        CI = "1";
        PLAYWRIGHT_BROWSERS_PATH = config.playwrightBrowsers;
        PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
        PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
        # Without a fontconfig, headless browsers in the sandbox render no
        # text and may close mid-test.
        FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        # WebKit (WebKitGTK) needs an EGL display even headless, and the
        # sandbox has no GPU driver: Mesa's software renderer, surfaceless.
        __EGL_VENDOR_LIBRARY_FILENAMES = "${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json";
        LD_LIBRARY_PATH = "${pkgs.mesa}/lib";
        EGL_PLATFORM = "surfaceless";
        LIBGL_ALWAYS_SOFTWARE = "1";
      };

      # The built language packages the specs of each language need.
      e2ePackages = pkgs.linkFarm "e2e-packages" [
        {
          name = "ocaml";
          path = config.packages.ocaml;
        }
        {
          name = "oxcaml";
          path = config.packages.oxcaml;
        }
        {
          name = "koka";
          path = config.packages.koka;
        }
        {
          name = "lambda-template";
          path = config.packages.lambda-template;
        }
        {
          name = "lambda-template-rust";
          path = config.packages.lambda-template-rust;
        }
        {
          name = "javascript";
          path = config.packages.javascript;
        }
        {
          name = "typescript";
          path = config.packages.typescript;
        }
        {
          name = "sql";
          path = config.packages.sql;
        }
        {
          name = "effekt";
          path = config.packages.effekt;
        }
        {
          name = "python";
          path = config.packages.python;
        }
        {
          name = "lua";
          path = config.packages.lua;
        }
        {
          name = "prolog";
          path = config.packages.prolog;
        }
        {
          name = "rust";
          path = config.packages.rust;
        }
        {
          name = "gleam";
          path = config.packages.gleam;
        }
        {
          name = "typst";
          path = config.packages.typst;
        }
        {
          name = "rocq";
          path = config.packages.rocq;
        }
        {
          name = "haskell";
          path = config.packages.haskell;
        }
        {
          name = "agda";
          path = config.packages.agda;
        }
        {
          name = "sml";
          path = config.packages.sml;
        }
        {
          name = "logic";
          path = config.packages.logic;
        }
        {
          name = "linear-logic";
          path = config.packages.linear-logic;
        }
        {
          name = "modal-logic";
          path = config.packages.modal-logic;
        }
        {
          name = "lambda";
          path = config.packages.lambda;
        }
        {
          name = "calculus";
          path = config.packages.calculus;
        }
        {
          name = "scheme";
          path = config.packages.scheme;
        }
      ];
    in
    {
      packages.e2e-packages = e2ePackages;

      checks.e2e = config.npmTask {
        name = "e2e";
        sources = lib.fileset.unions [
          config.fileSets.npm
          config.fileSets.packages
          ../packages/conformance/fixtures
          ../tests
          ../playwright.config.ts
        ];
        script = ''
          export HOME=$TMPDIR
          node tests/prepare.ts $TMPDIR/e2e
          E2E_DIR=$TMPDIR/e2e npm run e2e -- --reporter=line || {
            for f in test-results/*/error-context.md; do
              [ -e "$f" ] && { echo "== $f"; cat "$f"; }
            done
            exit 1
          }
        '';
        env = playwrightEnv // {
          PLAYGROUND_PACKAGES = config.packages.e2e-packages;
          E2E_CONSUMER = config.packages.consumer-site;
          E2E_DOCS = config.packages.site;
        };
      };

      devshells.default.commands = [
        {
          category = "verify";
          name = "e2e";
          help = "Playwright in Chromium, Firefox and WebKit (a file or --project narrows them)";
          command = ''
            cd "$PRJ_ROOT"
            : "''${PLAYGROUND_PACKAGES:=$(nix build --no-link --print-out-paths ".#e2e-packages")}"
            export PLAYGROUND_PACKAGES
            : "''${E2E_CONSUMER:=$(nix build --no-link --print-out-paths ".#consumer-site")}"
            export E2E_CONSUMER
            : "''${E2E_DOCS:=$(nix build --no-link --print-out-paths ".#site")}"
            export E2E_DOCS
            node tests/prepare.ts .cache/e2e && exec playwright test "$@"
          '';
        }
      ];
    };
}
