"""Draws the Paidia marks (a brace riding a skateboard, palette "Navy lime"), the horizontal
lockups (the mark with the name beside it) and the repositories' social previews.

Run: nix run .#logos   (rewrites this repository's files next to this script)
     nix run .#logos -- --all [DIR]   (also the languages files, the org lockup and every social
                                       preview, as SVG and PNG, into DIR, default the current
                                       directory)
Without Nix: JETBRAINS_MONO_DIR names the directory of JetBrainsMono-<weight>.otf (nixpkgs'
`jetbrains-mono`, share/fonts/opentype), and python3 has fontTools; --all also needs resvg.
Text becomes outlines (JetBrains Mono, OFL-1.1), so the SVGs need no font. Each lockup comes as
two files: dark text for light backgrounds, and `-dark` (white text) for dark backgrounds.
"""

import os
import subprocess
import sys
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

FONTS = Path(os.environ["JETBRAINS_MONO_DIR"])

NAVY = "#0b1f4b"
DEEP = "#040b1f"
LIME = "#c6f432"
ORANGE = "#ff7a45"
WHITE = "#ffffff"


def stroke(d, colour, width):
    return (
        f'<path d="{d}" fill="none" stroke="{colour}" stroke-width="{width}" '
        f'stroke-linecap="round" stroke-linejoin="round"/>'
    )


# A brace as a stroke, its stem on x = 246, its top at y = 150, 220 tall.
BRACE = (
    "M276 150Q246 150 246 180V242Q246 260 222 260Q246 260 246 278V340Q246 370 276 370"
)
SPEED = "M50 250H90M40 300H100M60 350H100"


def tile(fill):
    return f'<rect width="512" height="512" fill="{fill}"/>'


def mark(background, rider, board, wheels):
    """The brace standing on a skateboard, tilted as if it rolls up to the right, with speed
    lines behind it. The three marks share three colours, each on a tile of its own."""
    deck = f'<rect x="96" y="390" width="320" height="30" rx="15" fill="{board}"/>'
    wheel = "".join(f'<circle cx="{x}" cy="442" r="24" fill="{wheels}"/>' for x in (150, 362))
    ride = f'<g transform="rotate(-9 256 410)">{deck}{wheel}{stroke(BRACE, rider, 46)}</g>'
    return tile(background) + ride + stroke(SPEED, wheels, 13)


def mark_framework():
    return mark(NAVY, LIME, ORANGE, WHITE)


def mark_org():
    return mark(LIME, NAVY, ORANGE, NAVY)


def mark_languages():
    return mark(ORANGE, NAVY, LIME, NAVY)


def font(weight):
    return TTFont(FONTS / f"JetBrainsMono-{weight}.otf")


def text_path(text, weight, size, x, y):
    """The outline of `text` as path data, left at x, baseline at y; and its width."""
    f = font(weight)
    glyphs, cmap = f.getGlyphSet(), f.getBestCmap()
    scale = size / f["head"].unitsPerEm
    pen = SVGPathPen(glyphs)
    cursor = x
    for ch in text:
        name = cmap[ord(ch)]
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, cursor, y)))
        cursor += f["hmtx"][name][0] * scale
    return pen.getCommands(), cursor - x


def ascender(weight, size):
    """The height of a lowercase ascender ("l") above the baseline."""
    f = font(weight)
    glyphs = f.getGlyphSet()
    pen = BoundsPen(glyphs)
    glyphs[f.getBestCmap()[ord("l")]].draw(pen)
    return pen.bounds[3] * size / f["head"].unitsPerEm


def svg(width, height, body, title):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:g} {height:g}" width="{width:g}" '
        f'height="{height:g}" role="img" aria-label="{title}"><title>{title}</title>{body}</svg>\n'
    )


def rounded(mark, x, y, size):
    """The mark at (x, y), size wide, with the corners every app icon here has."""
    clip = f"c{x:g}"
    return (
        f'<clipPath id="{clip}"><rect width="512" height="512" rx="112"/></clipPath>'
        f'<g transform="translate({x:g} {y:g}) scale({size / 512:g})"><g clip-path="url(#{clip})">{mark}</g></g>'
    )


def lockup(mark, name, colour):
    """The mark, 128 high, and the name beside it, centred on the mark."""
    size = 72
    baseline = 64 + ascender("ExtraBold", size) / 2
    d, width = text_path(name, "ExtraBold", size, 164, baseline)
    body = rounded(mark, 0, 0, 128) + f'<path d="{d}" fill="{colour}"/>'
    return svg(round(164 + width), 128, body, name)


def social(mark, name, lines):
    defs = (
        '<defs><pattern id="d" width="32" height="32" patternUnits="userSpaceOnUse">'
        f'<circle cx="2" cy="2" r="2" fill="{WHITE}" fill-opacity=".07"/></pattern></defs>'
        f'<rect width="1280" height="640" fill="{DEEP}"/><rect width="1280" height="640" fill="url(#d)"/>'
    )
    body = [defs, rounded(mark, 110, 150, 340)]
    org, _ = text_path("paidia-dev/", "Medium", 34, 500, 238)
    body.append(f'<path d="{org}" fill="{LIME}"/>')
    # The name at 70, or smaller when it would run past the margin.
    room = 1280 - 502 - 80
    title_size = min(70, 70 * room / text_path(name, "ExtraBold", 70, 0, 0)[1])
    title, _ = text_path(name, "ExtraBold", title_size, 500, 322)
    body.append(f'<path d="{title}" fill="{WHITE}"/>')
    # The taglines share one size, the largest that keeps the longest inside the margin.
    size = min(27, 27 * room / max(text_path(line, "Medium", 27, 0, 0)[1] for line in lines))
    for i, line in enumerate(lines):
        d, _ = text_path(line, "Medium", size, 502, 398 + i * size * 1.6)
        body.append(f'<path d="{d}" fill="{WHITE}" fill-opacity=".72"/>')
    return svg(1280, 640, "".join(body), name)


def main():
    args = [a for a in sys.argv[1:] if a != "--all"]
    everything = "--all" in sys.argv[1:]
    here = Path(__file__).resolve().parent
    out = Path(args[0]) if args else (Path.cwd() if everything else here)
    out.mkdir(parents=True, exist_ok=True)
    marks = {
        "paidia": mark_framework(),
        "paidia-dev": mark_org(),
        "languages": mark_languages(),
    }
    files = {}
    for name, mark in marks.items():
        files[name] = svg(512, 512, mark, "paidia languages" if name == "languages" else name)
        files[f"{name}-horizontal"] = lockup(mark, name, NAVY)
        files[f"{name}-horizontal-dark"] = lockup(mark, name, WHITE)
    # This repository holds the framework's files and the org's mark; the rest belong elsewhere.
    own = {"paidia", "paidia-horizontal", "paidia-horizontal-dark", "paidia-dev"}
    for name, text in files.items():
        if everything or name in own:
            (out / f"{name}.svg").write_text(text)
    if not everything:
        return
    previews = {
        "paidia-social": social(
            mark_framework(),
            "paidia",
            ["Code playgrounds for any language, on any site.", "Sandboxed, in the browser or on your own server."],
        ),
        "languages-social": social(
            mark_languages(),
            "languages",
            ["Ready-made playgrounds for Paidia:", "functional, imperative, logic and proof languages."],
        ),
        "paidia-dev.github.io-social": social(
            mark_org(),
            "paidia-dev.github.io",
            ["Try Paidia's playgrounds: edit and run code on the page.", "Every ready-made language, sandboxed in your browser."],
        ),
    }
    for name, text in previews.items():
        (out / f"{name}.svg").write_text(text)
    for name in files:
        width = ["--width", "1024"] if name in marks else ["--height", "256"]
        subprocess.run(["resvg", *width, out / f"{name}.svg", out / f"{name}.png"], check=True)
    for name in previews:
        subprocess.run(["resvg", out / f"{name}.svg", out / f"{name}.png"], check=True)


main()
