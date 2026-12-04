#!/usr/bin/env python3
"""Print the TERRAIN_COLORS block from the shipped terrain tiles.

Each flat color is the average colour of its tile, averaged in linear light (an
eye averages the light a textured hex sends it, not its sRGB numbers) and
converted back to sRGB. Transparent pixels are left out: their hole is covered
by a neighbour of the same terrain in a uniform area. Run with

    npm run colors

and paste the block into src/model.ts. Re-run it after `npm run sprites`
regenerates the tiles, otherwise the two modes drift apart again.
"""

import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
TERRAIN = ROOT / "public" / "terrain"


def to_linear(c: int) -> float:
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def to_srgb(v: float) -> int:
    v = max(0.0, min(1.0, v))
    c = v * 12.92 if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
    return round(c * 255)


def average(png: pathlib.Path) -> str:
    from PIL import Image

    r = g = b = a = 0.0
    for red, green, blue, alpha in Image.open(png).convert("RGBA").getdata():
        w = alpha / 255
        if w == 0:
            continue
        a += w
        r += to_linear(red) * w
        g += to_linear(green) * w
        b += to_linear(blue) * w
    if a == 0:
        return "#808080"
    return f"#{to_srgb(r / a):02x}{to_srgb(g / a):02x}{to_srgb(b / a):02x}"


def main() -> None:
    manifest = json.loads((TERRAIN / "manifest.json").read_text())
    print("export const TERRAIN_COLORS: Record<Terrain, string> = {")
    for tile in manifest["tiles"]:
        png = TERRAIN / tile["file"]
        if png.exists():
            print(f"  {tile['terrain']}: '{average(png)}',")
    print("};")


if __name__ == "__main__":
    main()
