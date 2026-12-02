#!/usr/bin/env python3
"""Contact sheet of every CAD layer of one floor: each panel = all ink in light grey + ONE layer in colour.

Use it in Step 1 before writing data/cal.json "roles", especially when the plan is drawn on layer 0 and the extractor
split it into 0@ACI<n> colour layers: look at each panel and decide which layer is structural wall, new partition,
door swing, window, cabinet / furniture, sanitary fixture, annotation. Never guess a role from the layer name alone —
named layers such as WALL can belong to a detail drawing beside the plan.

Usage: python3 scripts/plot_layers.py debug/cad_1F.json debug/layers_1F.png [--top 24] [--min 20]
"""
import argparse
import json
import math

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cad")
    ap.add_argument("out")
    ap.add_argument("--top", type=int, default=24, help="max layers to show (largest first)")
    ap.add_argument("--min", type=int, default=20, help="skip layers with fewer segments")
    a = ap.parse_args()
    d = json.load(open(a.cad, encoding="utf-8"))
    flip = 1 if d.get("frame") == "world" else -1          # world frame: +Z south → draw with z down
    layers = sorted(((k, v["s"]) for k, v in d["layers"].items() if len(v["s"]) >= a.min), key=lambda kv: -len(kv[1]))
    layers = layers[:a.top]
    arcs = {}
    for r in d.get("arcs", []):
        arcs[r["layer"]] = arcs.get(r["layer"], 0) + 1
    allseg = [((s[0], s[1] * flip), (s[2], s[3] * flip)) for _, S in layers for s in S]
    n = len(layers)
    cols = min(4, n) or 1
    rows = math.ceil(n / cols) or 1
    fig, axes = plt.subplots(rows, cols, figsize=(cols * 5, rows * 4.4), squeeze=False)
    for ax in axes.flat:
        ax.set_axis_off()
    for ax, (name, S) in zip(axes.flat, layers):
        ax.add_collection(LineCollection(allseg, colors="#d0d0d0", linewidths=0.3))
        ax.add_collection(LineCollection([((s[0], s[1] * flip), (s[2], s[3] * flip)) for s in S], colors="#d0182b", linewidths=0.7))
        ax.autoscale()
        ax.set_aspect("equal")
        if flip == 1:
            ax.invert_yaxis()
        ax.set_title(f"{name}  ·  {len(S)} segs" + (f" · {arcs[name]} arcs" if arcs.get(name) else ""), fontsize=9,
                     fontfamily=["PingFang SC", "Heiti SC", "Arial Unicode MS", "DejaVu Sans"])
    fig.suptitle(f"{a.cad}: red = the layer, grey = everything else. Map roles in data/cal.json from what you SEE.", fontsize=11)
    fig.tight_layout(rect=[0, 0, 1, 0.97])
    fig.savefig(a.out, dpi=110)
    print(f"wrote {a.out}: {n} layers")


if __name__ == "__main__":
    main()
