# `nix run .#logos': docs/logo/make.py, which draws the marks from code, with
# python3 (fontTools), resvg (for --all) and JetBrains Mono from nixpkgs. By
# default it rewrites docs/logo/*.svg in place, so it must run from the
# repository's root; `checks.logos' fails when a committed mark differs from
# what the script draws.
{
  perSystem =
    { pkgs, ... }:
    let
      python = pkgs.python3.withPackages (ps: [ ps.fonttools ]);
      fonts = "${pkgs.jetbrains-mono}/share/fonts/opentype";
      logos = pkgs.writeShellApplication {
        name = "logos";
        runtimeInputs = [
          python
          pkgs.resvg
        ];
        text = ''
          export JETBRAINS_MONO_DIR=${fonts}
          exec python3 -I docs/logo/make.py "$@"
        '';
      };
    in
    {
      apps.logos = {
        type = "app";
        program = "${logos}/bin/logos";
        meta.description = "Rewrite docs/logo/*.svg from docs/logo/make.py";
      };

      checks.logos =
        pkgs.runCommand "logos-current"
          {
            nativeBuildInputs = [ python ];
            JETBRAINS_MONO_DIR = fonts;
            src = ../../docs/logo;
          }
          ''
            mkdir drawn
            python3 -I $src/make.py drawn
            for f in drawn/*.svg; do
              cmp "$f" "$src/$(basename "$f")" \
                || { echo "docs/logo/$(basename "$f") differs from make.py; run nix run .#logos" >&2; exit 1; }
            done
            touch $out
          '';
    };
}
