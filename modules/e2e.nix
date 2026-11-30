# The browser tests (tests/sandbox.spec.ts) in Chromium, Firefox and WebKit
# from nixpkgs (playwright.nix):
#
#   checks.e2e   tests/prepare.ts builds the frames, the test packages and
#                the harness page; Playwright serves them twice (full headers,
#                none) and checks that a package runs contained and that a
#                hostile one cannot get out.
#
# The dev shell's `e2e' runs the same against .cache/e2e.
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
    in
    {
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
        env = playwrightEnv;
      };

      devshells.default.commands = [
        {
          category = "verify";
          name = "e2e";
          help = "Playwright in Chromium, Firefox and WebKit (a file or --project narrows them)";
          command = ''
            cd "$PRJ_ROOT"
            node tests/prepare.ts .cache/e2e && exec playwright test "$@"
          '';
        }
      ];
    };
}
