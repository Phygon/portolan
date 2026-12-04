#!/usr/bin/env python3
"""Turn csmapfx terrain GIFs into the RGBA PNG sprites portolan renders with.

Reads 64x64 GIF tiles from assets-src/terrain/ (copied out of the csmapfx repo,
not committed) and writes public/terrain/<terrain>.png plus manifest.json.

GIF transparency is a palette index, and PIL applies it in convert("RGBA"), so
the result keeps csmapfx's hard 1-bit edges.

Provenance below was derived by comparing git blob hashes of every tile at csmapfx
HEAD against the tiles in 931ed34 ("initial version from Phygon", 2018): a tile
whose blob is unchanged there comes from the original CSMap; the rest were added
later (csmapfx 2020/2026 commits, and 254b08d 2021 "thanks to xolgrim and perat
for these new terrain images"). Post-2018 tiles are marked for license
clarification.

Usage: python3 scripts/build-terrain-sprites.py [--src assets-src/terrain] [--out public/terrain]
"""

import argparse
import json
import pathlib
import sys

from PIL import Image

TILE_SIZE = 64

# portolan Terrain id (src/model.ts) -> csmapfx terrain/<file>, provenance.
# The id follows the CR terrain name, the file follows the csmapfx terrain table
# (symbols.cpp) and datablock::parseTerrain.
TILES = [
    ("unknown", "undefined.gif", "phygon-2018"),
    ("ocean", "ocean.gif", "phygon-2018"),
    ("swamp", "swamp.gif", "phygon-2018"),
    ("plains", "plains.gif", "phygon-2018"),
    ("desert", "desert.gif", "phygon-2018"),
    ("forest", "forest.gif", "phygon-2018"),
    ("highland", "highland.gif", "phygon-2018"),
    ("mountain", "mountain.gif", "phygon-2018"),
    ("glacier", "glacier.gif", "phygon-2018"),
    ("volcano", "volcano.gif", "phygon-2018"),
    ("volcanoActive", "activevolcano.gif", "csmapfx-post-2018"),
    ("packice", "packice.gif", "csmapfx-post-2018"),
    ("iceberg", "iceberg.gif", "phygon-2018"),
    ("icefloe", "eisscholle.gif", "csmapfx-post-2018"),
    ("floor", "corridor.gif", "csmapfx-post-2018"),  # CR name "Gang"
    ("wall", "wall.gif", "csmapfx-post-2018"),       # CR name "Wand"
    ("hall", "hall.gif", "csmapfx-post-2018"),       # CR name "Halle"
    ("fog", "fog.gif", "csmapfx-post-2018"),         # CR name "Nebel"
    ("fogDense", "thickfog.gif", "csmapfx-post-2018"),  # CR name "Dichter Nebel"
    ("firewall", "firewall.gif", "phygon-2018"),
    ("mahlstrom", "mahlstrom.gif", "phygon-2018"),
]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--src", default="assets-src/terrain", help="directory with the source GIFs")
    ap.add_argument("--out", default="public/terrain", help="directory for the generated PNGs")
    args = ap.parse_args()

    src = pathlib.Path(args.src)
    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    manifest = {"width": TILE_SIZE, "height": TILE_SIZE, "tiles": []}
    missing = []

    for terrain, source, provenance in TILES:
        gif = src / source
        if not gif.is_file():
            missing.append(source)
            continue

        image = Image.open(gif).convert("RGBA")
        if image.size != (TILE_SIZE, TILE_SIZE):
            print(f"{source}: expected {TILE_SIZE}x{TILE_SIZE}, got {image.size[0]}x{image.size[1]}", file=sys.stderr)
            return 1

        name = f"{terrain}.png"
        image.save(out / name)

        entry = {
            "terrain": terrain,
            "file": name,
            "source": source,
            "provenance": provenance,
            "license": "ISC",
        }
        if provenance != "phygon-2018":
            entry["clarification"] = "pending"
        manifest["tiles"].append(entry)

    if missing:
        print(f"missing source GIFs: {', '.join(missing)}", file=sys.stderr)
        return 1

    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    own = sum(1 for t in manifest["tiles"] if t["provenance"] == "phygon-2018")
    print(f"{len(manifest['tiles'])} sprites -> {out}/ ({own} from the 2018 CSMap set, "
          f"{len(manifest['tiles']) - own} added later in csmapfx)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
