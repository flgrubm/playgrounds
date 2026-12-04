"""Draws the playgroundkit marks (a brace riding a skateboard, palette "Navy lime"), the horizontal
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


# The riders: glyphs as strokes, h tall, their stem on x, their top at y.
def brace(x, y, h=220):
    m = y + h / 2
    return (
        f"M{x + 30} {y}Q{x} {y} {x} {y + 30}V{m - 18}Q{x} {m} {x - 24} {m}"
        f"Q{x} {m} {x} {m + 18}V{y + h - 30}Q{x} {y + h} {x + 30} {y + h}"
    )


def paren(x, y, h=220):
    return f"M{x + 34} {y}Q{x - 44} {y + h / 2} {x + 34} {y + h}"


def bracket(x, y, h=220):
    return f"M{x + 36} {y}H{x}V{y + h}H{x + 36}"


SPEED = "M50 250H90M40 300H100M60 350H100"


def skater(riders, board, wheels, x0=96, x1=416):
    """Glyphs (path data and colour) standing on a skateboard from x0 to x1, tilted as if it
    rolls up to the right."""
    deck = f'<rect x="{x0}" y="390" width="{x1 - x0}" height="30" rx="15" fill="{board}"/>'
    wheel = "".join(f'<circle cx="{x}" cy="442" r="24" fill="{wheels}"/>' for x in (x0 + 54, x1 - 54))
    glyphs = "".join(stroke(glyph, colour, 46) for glyph, colour in riders)
    return f'<g transform="rotate(-9 256 410)">{deck}{wheel}{glyphs}</g>'


def tile(fill):
    return f'<rect width="512" height="512" fill="{fill}"/>'


def mark_framework():
    return tile(NAVY) + skater([(brace(246, 150), LIME)], ORANGE, WHITE) + stroke(SPEED, WHITE, 13)


def mark_org():
    """The framework's mark in reverse: a navy brace on a lime tile."""
    return tile(LIME) + skater([(brace(246, 150), NAVY)], ORANGE, NAVY) + stroke(SPEED, NAVY, 13)


def mark_languages():
    """Three glyphs riding one board: many languages on one framework."""
    h = 156
    riders = [(brace(180, 367 - h, h), LIME), (paren(286, 367 - h, h), WHITE), (bracket(391, 367 - h, h), LIME)]
    return tile(NAVY) + skater(riders, ORANGE, WHITE, 90, 470) + stroke(SPEED, WHITE, 13)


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
    org, _ = text_path("playgroundkit/", "Medium", 34, 500, 238)
    body.append(f'<path d="{org}" fill="{LIME}"/>')
    title, _ = text_path(name, "ExtraBold", 70, 500, 322)
    body.append(f'<path d="{title}" fill="{WHITE}"/>')
    # The taglines share one size, the largest that keeps the longest inside the margin.
    room = 1280 - 502 - 80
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
        "code-playgrounds": mark_framework(),
        "playgroundkit": mark_org(),
        "languages": mark_languages(),
    }
    files = {}
    for name, mark in marks.items():
        files[name] = svg(512, 512, mark, "playgroundkit languages" if name == "languages" else name)
        files[f"{name}-horizontal"] = lockup(mark, name, NAVY)
        files[f"{name}-horizontal-dark"] = lockup(mark, name, WHITE)
    # This repository holds the framework's files and the org's mark; the rest belong elsewhere.
    own = {"code-playgrounds", "code-playgrounds-horizontal", "code-playgrounds-horizontal-dark", "playgroundkit"}
    for name, text in files.items():
        if everything or name in own:
            (out / f"{name}.svg").write_text(text)
    if not everything:
        return
    previews = {
        "code-playgrounds-social": social(
            mark_framework(),
            "code-playgrounds",
            ["Code playgrounds for any language, on any site.", "Sandboxed, in the browser or on your own server."],
        ),
        "languages-social": social(
            mark_languages(),
            "languages",
            ["Ready-made playgrounds for code-playgrounds:", "functional, imperative, logic and proof languages."],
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
