# The development shell (`numtide/devshell'), entered by direnv through
# .envrc, or by hand with `nix develop'. `menu' lists the commands.
#
# Every tool comes from here: jj, Node.js (node-modules.nix's `nodejs'),
# Biome and the TypeScript language server for Claude Code; treefmt comes
# from treefmt.nix, Playwright's browsers from playwright.nix. The npm
# packages' own binaries (vitest, tsc, playwright) come through
# node_modules/.bin.
#
# On entry the shell links node_modules from the store
# (`packages.node-modules') into ./node_modules, one symlink per entry, so the
# directory stays writable for Vite's caches; a garbage collector's root at
# .cache/node-modules holds the store's copy. Nix reads the flake through the
# git index, which only a jj command writes, so `check' snapshots the working
# copy first. Command names avoid shell builtins (`test'), hence `tests'.
#
#   tests, lint, check   the verify commands; `e2e' is defined in e2e.nix
#   playgrounds          the package author's command (packages/build/cli.ts)
#   up                   update flake.lock and commit it with jj
{ inputs, ... }:
{
  imports = [ inputs.devshell.flakeModule ];

  perSystem =
    { config, pkgs, ... }:
    let
      nodeModules = "${config.packages.node-modules}/node_modules";
    in
    {
      devshells.default = {
        devshell.packages = [
          pkgs.jujutsu
          config.nodejs
          pkgs.biome
          pkgs.typescript-language-server
        ];

        # `nix develop' sets PRJ_ROOT to the directory it is run from; every
        # command goes through PRJ_ROOT, so it is corrected first, to the
        # nearest directory up holding flake.nix.
        devshell.startup.prj-root.text = ''
          root=$PRJ_ROOT
          while [ "$root" != / ] && [ ! -e "$root/flake.nix" ]; do root=''${root%/*}; root=''${root:-/}; done
          [ -e "$root/flake.nix" ] && export PRJ_ROOT=$root
        '';

        # The temporary exception to the npm age gate (`before=` in the .npmrc
        # files) ends on 2027-01-15: from then, say so until the lines are gone.
        devshell.startup.age-gate.deps = [ "prj-root" ];
        devshell.startup.age-gate.text = ''
          if [ "$(date -u +%Y%m%d)" -ge 20270115 ] \
            && grep -qs '^before=' "$PRJ_ROOT/.npmrc" "$PRJ_ROOT/tests/consumer/.npmrc" "$PRJ_ROOT/site/.npmrc"; then
            echo "The age-gate exception ended on 2027-01-15: delete the before= lines in the .npmrc files, and their notes in AGENTS.md, .claude/rules/typescript.md and docs/plan.md D19." >&2
          fi
        '';

        devshell.startup.node-modules.deps = [ "prj-root" ];
        devshell.startup.node-modules.text = ''
          nm="$PRJ_ROOT/node_modules"
          mkdir -p "$nm" "$PRJ_ROOT/.cache"
          nix-store --add-root "$PRJ_ROOT/.cache/node-modules" --realise ${config.packages.node-modules} >/dev/null \
            || echo "could not root node_modules at .cache/node-modules" >&2
          for entry in ${nodeModules}/* ${nodeModules}/.[!.]*; do
            [ -e "$entry" ] || continue
            link="$nm/''${entry##*/}"
            if [ -e "$link" ] && [ ! -L "$link" ]; then
              echo "node_modules/''${entry##*/} is not a link into the store; leaving it alone" >&2
              continue
            fi
            ln -sfn "$entry" "$link"
          done
          for link in "$nm"/* "$nm"/.[!.]*; do
            [ -L "$link" ] || continue
            case "$(readlink "$link")" in
              ${nodeModules}/*) ;;
              ${builtins.storeDir}/*) rm "$link" ;;
            esac
          done
        '';

        env = [
          {
            name = "PATH";
            prefix = "${nodeModules}/.bin";
          }
          {
            name = "ASTRO_TELEMETRY_DISABLED";
            value = "1";
          }
        ];

        commands = [
          {
            category = "verify";
            name = "tests";
            help = "vitest: the unit tests (a file or -t NAME narrows them)";
            command = ''cd "$PRJ_ROOT" && exec vitest run "$@"'';
          }
          {
            category = "verify";
            name = "lint";
            help = "biome lint, then tsc --noEmit (strict TypeScript over the repo)";
            command = ''cd "$PRJ_ROOT" && biome lint --error-on-warnings && tsc --noEmit'';
          }
          {
            category = "verify";
            name = "check";
            help = "Snapshot the working copy so nix sees new files, then run every flake check";
            command = ''
              jj util snapshot >/dev/null 2>&1 || true
              nix flake check --max-jobs auto --cores 0 "$@"
            '';
          }
          {
            category = "verify";
            name = "playgrounds";
            help = "The playgrounds command: check, exercises, precompute, compose (docs/guide.md)";
            command = ''exec node "$PRJ_ROOT/packages/build/cli.ts" "$@"'';
          }
          {
            category = "maintain";
            name = "up";
            help = "Update this flake and commit the lock file (jj)";
            # `nix flake update --commit-lock-file' makes a *git* commit,
            # which bypasses jj; this reproduces its message with jj instead.
            command = ''
              set -eu
              isolated=0
              if [ -n "$(jj diff -r @ --name-only)" ] || \
                 [ -n "$(jj log --no-graph -r @ -T description)" ]; then
                jj new
                isolated=1
              fi
              err=$(mktemp)
              trap 'rm -f "$err"' EXIT
              if ! nix flake update 2>"$err"; then
                cat "$err" >&2
                if [ "$isolated" = 1 ]; then jj abandon; fi
                exit 1
              fi
              cat "$err" >&2
              if [ -z "$(jj diff -r @ --name-only)" ]; then
                echo "flake.lock is already up to date; nothing to commit."
                if [ "$isolated" = 1 ]; then jj abandon; fi
                exit 0
              fi
              updates=$(awk '/^•/{p=1} p' "$err")
              if [ -n "$updates" ]; then
                msg="flake.lock: Update

              Flake lock file updates:

              $updates"
              else
                msg="flake.lock: Update"
              fi
              jj commit -m "$msg"
            '';
          }
        ];
      };
    };
}
