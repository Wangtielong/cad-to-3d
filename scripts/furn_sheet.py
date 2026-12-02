#!/usr/bin/env python3
"""Contact sheet of every modelled furniture box over its CAD symbol: one zoomed panel per box.

Run it after writing furniture[] (Step 3) and look at EVERY panel. A correct box hugs its own symbol: the magenta edge
sits on the symbol's outer line on all four sides, nothing of the symbol pokes out, and the box does not reach over a
neighbouring symbol (a nightstand is its own box, not part of the bed; a desk and its stool are two boxes). Oval and
round types are drawn as the ellipse the renderer builds. Panels that cad_check reports as "cuts its symbol" have a red
title. Fix the coordinates from the symbol lines (or inserts[] corners), never by eye.

Usage: python3 scripts/furn_sheet.py data/white.json debug/cad_1F.json debug/furn_1F.png [--floor 1F] [--pad 0.6]
"""
import argparse
import json
import math

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
from matplotlib.patches import Polygon

FONT = ["PingFang SC", "Heiti SC", "Arial Unicode MS", "DejaVu Sans"]


def outline(it):
    t, x, z, L, W = it[:5]
    a = it[5] if len(it) > 5 else 0
    c, s = math.cos(a), math.sin(a)
    if t.startswith("round") or t == "ovalTub":
        ra, rb = (min(L, W) / 2,) * 2 if t.startswith("round") else (L / 2, W / 2)
        uv = [(ra * math.cos(k / 48 * 2 * math.pi), rb * math.sin(k / 48 * 2 * math.pi)) for k in range(48)]
    else:
        uv = [(-L / 2, -W / 2), (L / 2, -W / 2), (L / 2, W / 2), (-L / 2, W / 2)]
    return [(x + u * c - v * s, z + u * s + v * c) for u, v in uv]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("white")
    ap.add_argument("cad")
    ap.add_argument("out")
    ap.add_argument("--floor")
    ap.add_argument("--pad", type=float, default=0.6)
    ap.add_argument("--cut", default="", help="comma list of furniture indices to title in red (from cad_check)")
    a = ap.parse_args()
    data = json.load(open(a.white, encoding="utf-8"))
    floors = data["floors"]
    fk = a.floor or next(iter(floors))
    F = floors[fk]
    cad = json.load(open(a.cad, encoding="utf-8"))
    segs = [s for v in cad["layers"].values() for s in v["s"]]
    cut = {int(i) for i in a.cut.split(",") if i.strip()}
    items = [(i, it) for i, it in enumerate(F.get("furniture", [])) if isinstance(it, list) and isinstance(it[1], (int, float))]
    n = len(items)
    cols = min(6, n) or 1
    rows = math.ceil(n / cols) or 1
    fig, axes = plt.subplots(rows, cols, figsize=(cols * 3.2, rows * 3.4), squeeze=False)
    for ax in axes.flat:
        ax.set_axis_off()
    for ax, (i, it) in zip(axes.flat, items):
        P = outline(it)
        xs, zs = [p[0] for p in P], [p[1] for p in P]
        x0, x1, z0, z1 = min(xs) - a.pad, max(xs) + a.pad, min(zs) - a.pad, max(zs) + a.pad
        S = [((s[0], s[1]), (s[2], s[3])) for s in segs
             if max(s[0], s[2]) >= x0 and min(s[0], s[2]) <= x1 and max(s[1], s[3]) >= z0 and min(s[1], s[3]) <= z1]
        ax.add_collection(LineCollection(S, colors="#333333", linewidths=0.5))
        for j, other in items:
            if j != i:
                Q = outline(other)
                if max(q[0] for q in Q) >= x0 and min(q[0] for q in Q) <= x1 and max(q[1] for q in Q) >= z0 and min(q[1] for q in Q) <= z1:
                    ax.add_patch(Polygon(Q, closed=True, fill=False, ec="#58a6ff", lw=0.8, ls="--"))
        ax.add_patch(Polygon(P, closed=True, fill=True, fc="#ff00ff22", ec="#d000d0", lw=1.6))
        ax.set_xlim(x0, x1)
        ax.set_ylim(z1, z0)
        ax.set_aspect("equal")
        ax.set_title(f"[{i}] {it[0]} {it[3]:.2f}×{it[4]:.2f}", fontsize=8, fontfamily=FONT, color="#d0182b" if i in cut else "black")
    fig.suptitle(f"{fk}: magenta = this box, blue dashed = other boxes, black = all CAD ink. The box must hug its own symbol.",
                 fontsize=10, fontfamily=FONT)
    fig.tight_layout(rect=[0, 0, 1, 0.985])
    fig.savefig(a.out, dpi=100)
    print(f"wrote {a.out}: {n} boxes")


if __name__ == "__main__":
    main()
