#!/usr/bin/env python3
"""
Cross-platform AutoCAD DXF layer & vector extractor.
Requires: pip install ezdxf

Usage:
  python3 scripts/extract_dxf_layers.py input.dxf output.json [--scale 0.001]

Notes:
  - Default scale 0.001 converts architectural millimetres -> metres.
  - Outputs the same layer JSON structure as extract_pdf_vectors.py.
"""
import argparse
import json
import math
import sys
from collections import defaultdict


def sample_arc(cx, cy, r, a0_deg, a1_deg, steps=12):
    a0 = math.radians(a0_deg)
    a1 = math.radians(a1_deg)
    if a1 < a0:
        a1 += math.tau
    pts = []
    for i in range(steps + 1):
        a = a0 + (a1 - a0) * i / steps
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def main():
    parser = argparse.ArgumentParser(description="Extract DXF vector geometry grouped by layer")
    parser.add_argument("dxf", help="Input DXF path")
    parser.add_argument("out", help="Output JSON path")
    parser.add_argument("--scale", type=float, default=0.001, help="Unit scale to metres (default: 0.001 for mm)")
    args = parser.parse_args()

    try:
        import ezdxf
    except ImportError:
        print("Error: ezdxf is required. Install with: pip install ezdxf", file=sys.stderr)
        sys.exit(1)

    doc = ezdxf.readfile(args.dxf)
    msp = doc.modelspace()
    sc = args.scale
    layers = defaultdict(lambda: {"s": [], "f": [], "p": []})
    xs, ys = [], []

    def add_seg(layer, x1, y1, x2, y2):
        ax, ay, bx, by = round(x1 * sc, 4), round(y1 * sc, 4), round(x2 * sc, 4), round(y2 * sc, 4)
        layers[layer]["s"].append([ax, ay, bx, by])
        xs.extend([ax, bx])
        ys.extend([ay, by])

    def handle_entity(e, fallback_layer=None):
        layer = e.dxf.layer if e.dxf.hasattr("layer") else (fallback_layer or "0")
        t = e.dxftype()
        if t == "LINE":
            add_seg(layer, e.dxf.start.x, e.dxf.start.y, e.dxf.end.x, e.dxf.end.y)
        elif t == "LWPOLYLINE":
            pts = list(e.get_points("xy"))
            if len(pts) >= 2:
                for i in range(len(pts) - 1):
                    add_seg(layer, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])
                if e.closed:
                    add_seg(layer, pts[-1][0], pts[-1][1], pts[0][0], pts[0][1])
                    flat = [round(v * sc, 4) for p in pts + [pts[0]] for v in p]
                    layers[layer]["p"].append(flat)
        elif t == "POLYLINE":
            pts = [(v.dxf.location.x, v.dxf.location.y) for v in e.vertices]
            if len(pts) >= 2:
                for i in range(len(pts) - 1):
                    add_seg(layer, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])
                if e.is_closed:
                    add_seg(layer, pts[-1][0], pts[-1][1], pts[0][0], pts[0][1])
        elif t == "ARC":
            pts = sample_arc(e.dxf.center.x, e.dxf.center.y, e.dxf.radius, e.dxf.start_angle, e.dxf.end_angle)
            for i in range(len(pts) - 1):
                add_seg(layer, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])
        elif t == "CIRCLE":
            pts = sample_arc(e.dxf.center.x, e.dxf.center.y, e.dxf.radius, 0, 360, steps=24)
            for i in range(len(pts) - 1):
                add_seg(layer, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])
        elif t == "INSERT":
            for ve in e.virtual_entities():
                handle_entity(ve, fallback_layer=layer)

    for entity in msp:
        handle_entity(entity)

    box = [min(xs), min(ys), max(xs), max(ys)] if xs else [0, 0, 0, 0]
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"box": box, "scale": sc, "layers": dict(layers)}, f, ensure_ascii=False)

    print(f"Extracted {len(layers)} DXF layers -> {args.out}")
    for name, data in sorted(layers.items(), key=lambda kv: len(kv[1]["s"]), reverse=True)[:25]:
        print(f"  {name}: {len(data['s'])} segments")


if __name__ == "__main__":
    main()
