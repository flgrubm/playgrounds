"""Draws the playgroundkit marks (palette "Teal gold") and the repositories' social previews.

Run: nix run .#logos   (rewrites code-playgrounds.svg and playgroundkit.svg next to this script)
     nix run .#logos -- --all [DIR]   (also the languages mark and every social preview, as SVG
                                       and PNG, into DIR, default the current directory)
Without Nix: JETBRAINS_MONO_DIR names the directory of JetBrainsMono-<weight>.otf (nixpkgs'
`jetbrains-mono`, share/fonts/opentype), and python3 has fontTools; --all also needs resvg.
Text becomes outlines (JetBrains Mono, OFL-1.1), so the SVGs need no font.
"""

import math
import os
import re
import subprocess
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

FONTS = Path(os.environ["JETBRAINS_MONO_DIR"])

TEAL = "#0f5257"
DEEP = "#093a3e"
CREAM = "#fdf3dc"
GOLD = "#f5b942"
CORAL = "#ff8a65"


def rpoly(pts, d):
    """Closed path through pts with each corner rounded by a quadratic of reach d."""
    out = []
    for i, p1 in enumerate(pts):
        p0, p2 = pts[i - 1], pts[(i + 1) % len(pts)]

        def toward(a, b):
            length = math.dist(a, b)
            t = min(d, length / 2) / length
            return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t

        a, b = toward(p1, p0), toward(p1, p2)
        out.append(("M" if i == 0 else "L") + f"{a[0]:.1f} {a[1]:.1f}Q{p1[0]:.1f} {p1[1]:.1f} {b[0]:.1f} {b[1]:.1f}")
    return "".join(out) + "Z"


def tri(x0, yc, w, h, fill, d):
    """Right-pointing triangle, left edge at x0, centred on yc, corners rounded."""
    path = rpoly([(x0, yc - h / 2), (x0, yc + h / 2), (x0 + w, yc)], d)
    return f'<path d="{path}" fill="{fill}"/>'


def stroke(d, colour, width):
    return (
        f'<path d="{d}" fill="none" stroke="{colour}" stroke-width="{width}" '
        f'stroke-linecap="round" stroke-linejoin="round"/>'
    )


def mirrored(half):
    """A left half-glyph (absolute coordinates; M, L, C only) followed by its mirror image."""
    out, i = [], 0
    for t in re.findall(r"[MLC]|-?\d+(?:\.\d+)?", half):
        if t in "MLC":
            out.append(t)
            i = 0
        else:
            out.append(f"{-float(t) if i % 2 == 0 else float(t):g} ")
            i += 1
    return half + " " + "".join(out)


# Glyphs as strokes around (0, 0), about 100 units tall.
BRACES = mirrored("M-14 -50 C-38 -50 -38 -34 -38 -20 L-38 -12 C-38 -4 -44 0 -56 0 C-44 0 -38 4 -38 12 L-38 20 C-38 34 -38 50 -14 50")
PARENS = mirrored("M-20 -50 C-58 -22 -58 22 -20 50")
BRACKETS = mirrored("M-18 -50 L-42 -50 L-42 50 L-18 50")

BRACE_LEFT = "M178 92 C132 92 132 126 132 170 L132 214 C132 240 110 256 78 256 C110 256 132 272 132 298 L132 342 C132 386 132 420 178 420"
BRACE_RIGHT = "M334 92 C380 92 380 126 380 170 L380 214 C380 240 402 256 434 256 C402 256 380 272 380 298 L380 342 C380 386 380 420 334 420"


def tile(fill):
    return f'<rect width="512" height="512" fill="{fill}"/>'


def mark_framework():
    return (
        tile(TEAL)
        + stroke(BRACE_LEFT + BRACE_RIGHT, CREAM, 34)
        + tri(214, 256, 128, 168, GOLD, 24)
    )


def mark_org():
    return (
        tile(TEAL)
        + stroke(BRACE_LEFT, CREAM, 34)
        + stroke(BRACE_RIGHT, GOLD, 34)
        + tri(214, 256, 128, 168, CORAL, 24)
    )


def mark_languages():
    out = [tile(TEAL)]
    size, gap = 176, 24
    origin = (512 - 2 * size - gap) / 2
    for i, glyph in enumerate([BRACES, PARENS, BRACKETS, None]):
        x, y = origin + (i % 2) * (size + gap), origin + (i // 2) * (size + gap)
        cx, cy = x + size / 2, y + size / 2
        out.append(f'<rect x="{x}" y="{y}" width="{size}" height="{size}" rx="40" fill="{DEEP if glyph else GOLD}"/>')
        if glyph:
            out.append(f'<g transform="translate({cx} {cy}) scale(1.05)">{stroke(glyph, CREAM, 17)}</g>')
        else:
            out.append(tri(cx - 38, cy, 82, 94, TEAL, 15))
    return "".join(out)


def text_path(text, weight, size, x, y):
    """The outline of `text` as path data, left at x, baseline at y; and its width."""
    font = TTFont(FONTS / f"JetBrainsMono-{weight}.otf")
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    scale = size / font["head"].unitsPerEm
    pen = SVGPathPen(glyphs)
    cursor = x
    for ch in text:
        name = cmap[ord(ch)]
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, cursor, y)))
        cursor += font["hmtx"][name][0] * scale
    return pen.getCommands(), cursor - x


def svg(width, height, body, title):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" '
        f'role="img" aria-label="{title}"><title>{title}</title>{body}</svg>\n'
    )


def social(mark, name, lines):
    defs = (
        '<defs><pattern id="d" width="32" height="32" patternUnits="userSpaceOnUse">'
        f'<circle cx="2" cy="2" r="2" fill="{CREAM}" fill-opacity=".07"/></pattern>'
        '<clipPath id="r"><rect width="512" height="512" rx="116"/></clipPath></defs>'
        f'<rect width="1280" height="640" fill="{DEEP}"/><rect width="1280" height="640" fill="url(#d)"/>'
    )
    body = [defs, f'<g transform="translate(110 150) scale(0.664)"><g clip-path="url(#r)">{mark}</g></g>']
    org, _ = text_path("playgroundkit/", "Medium", 34, 500, 238)
    body.append(f'<path d="{org}" fill="{GOLD}"/>')
    title, _ = text_path(name, "ExtraBold", 70, 500, 322)
    body.append(f'<path d="{title}" fill="{CREAM}"/>')
    # The taglines share one size, the largest that keeps the longest inside the margin.
    room = 1280 - 502 - 80
    size = min(27, 27 * room / max(text_path(line, "Medium", 27, 0, 0)[1] for line in lines))
    for i, line in enumerate(lines):
        d, _ = text_path(line, "Medium", size, 502, 398 + i * size * 1.6)
        body.append(f'<path d="{d}" fill="{CREAM}" fill-opacity=".72"/>')
    return "".join(body)


def main():
    args = [a for a in sys.argv[1:] if a != "--all"]
    everything = "--all" in sys.argv[1:]
    here = Path(__file__).resolve().parent
    out = Path(args[0]) if args else (Path.cwd() if everything else here)
    out.mkdir(parents=True, exist_ok=True)
    marks = {
        "playgroundkit": (mark_org(), "playgroundkit"),
        "code-playgrounds": (mark_framework(), "code-playgrounds"),
        "languages": (mark_languages(), "playgroundkit languages"),
    }
    # This repository holds two of the marks; the third belongs to `languages`.
    for name, (body, title) in marks.items():
        if everything or name != "languages":
            (out / f"{name}.svg").write_text(svg(512, 512, body, title))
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
    for name, body in previews.items():
        (out / f"{name}.svg").write_text(svg(1280, 640, body, name.removesuffix("-social")))
    for name in marks:
        subprocess.run(["resvg", "--width", "1024", out / f"{name}.svg", out / f"{name}.png"], check=True)
    for name in previews:
        subprocess.run(["resvg", out / f"{name}.svg", out / f"{name}.png"], check=True)


main()
