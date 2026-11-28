#!/usr/bin/env python3
"""
Cross-platform AutoCAD PDF vector & OCG layer extractor.
Requires: pip install pymupdf

Usage:
  python3 scripts/extract_pdf_vectors.py input.pdf output.json [--page 1] [--preview ref.jpg]

Output JSON format:
  {
    "box": [x0, y0, x1, y1],
    "rotation": 0 | 90 | 180 | 270,
    "layers": {
      "<layer_name>": {
        "s": [[x1, y1, x2, y2], ...],   # stroked line segments
        "f": [[[x, y], ...], ...],      # filled polygons
        "p": [[x1, y1, x2, y2, ...]]    # closed stroked polylines
      }
    }
  }
"""
import argparse
import json
import math
import sys
from collections import defaultdict


def main():
    parser = argparse.ArgumentParser(description="Extract AutoCAD vector paths & layers from PDF")
    parser.add_argument("pdf", help="Input PDF path")
    parser.add_argument("out", help="Output JSON path")
    parser.add_argument("--page", type=int, default=1, help="1-based page index (default: 1)")
    parser.add_argument("--preview", help="Optional JPEG preview output path (handles rotated sheets)")
    parser.add_argument("--width", type=int, default=2400, help="Preview image width in px (default: 2400)")
    args = parser.parse_args()

    try:
        import fitz  # PyMuPDF
    except ImportError:
        print("Error: PyMuPDF is required. Install with: pip install pymupdf", file=sys.stderr)
        sys.exit(1)

    doc = fitz.open(args.pdf)
    page = doc[args.page - 1]
    rect = page.mediabox
    layers = defaultdict(lambda: {"s": [], "f": [], "p": []})

    drawings = page.get_drawings()
    for d in drawings:
        layer = d.get("layer") or "_default"
        is_stroke = d.get("color") is not None
        is_fill = d.get("fill") is not None
        pts = []
        for item in d.get("items", []):
            kind = item[0]
            if kind == "l":
                p1, p2 = item[1], item[2]
                if is_stroke:
                    layers[layer]["s"].append([round(p1.x, 3), round(p1.y, 3), round(p2.x, 3), round(p2.y, 3)])
                pts.extend([[round(p1.x, 3), round(p1.y, 3)], [round(p2.x, 3), round(p2.y, 3)]])
            elif kind == "re":
                r = item[1]
                poly = [
                    [round(r.x0, 3), round(r.y0, 3)],
                    [round(r.x1, 3), round(r.y0, 3)],
                    [round(r.x1, 3), round(r.y1, 3)],
                    [round(r.x0, 3), round(r.y1, 3)],
                    [round(r.x0, 3), round(r.y0, 3)],
                ]
                if is_stroke:
                    for i in range(4):
                        layers[layer]["s"].append([poly[i][0], poly[i][1], poly[i + 1][0], poly[i + 1][1]])
                    layers[layer]["p"].append([c for p in poly for c in p])
                if is_fill:
                    layers[layer]["f"].append(poly[:-1])
            elif kind == "c":
                p0, p1, p2, p3 = item[1], item[2], item[3], item[4]
                prev = p0
                for k in range(1, 9):
                    t = k / 8.0
                    u = 1.0 - t
                    x = u**3 * p0.x + 3 * u**2 * t * p1.x + 3 * u * t**2 * p2.x + t**3 * p3.x
                    y = u**3 * p0.y + 3 * u**2 * t * p1.y + 3 * u * t**2 * p2.y + t**3 * p3.y
                    if is_stroke:
                        layers[layer]["s"].append([round(prev.x, 3), round(prev.y, 3), round(x, 3), round(y, 3)])
                    pts.append([round(x, 3), round(y, 3)])
                    prev = fitz.Point(x, y)
            elif kind == "qu":
                q = item[1]
                poly = [[round(p.x, 3), round(p.y, 3)] for p in (q.ul, q.ur, q.lr, q.ll)]
                if is_fill:
                    layers[layer]["f"].append(poly)
                if is_stroke:
                    for i in range(4):
                        a, b = poly[i], poly[(i + 1) % 4]
                        layers[layer]["s"].append([a[0], a[1], b[0], b[1]])

        if is_fill and len(pts) >= 3:
            layers[layer]["f"].append(pts)
        if is_stroke and len(pts) > 4:
            a, b = pts[0], pts[-1]
            if math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5:
                layers[layer]["p"].append([c for p in pts for c in p])

    result = {
        "box": [round(rect.x0, 3), round(rect.y0, 3), round(rect.x1, 3), round(rect.y1, 3)],
        "rotation": page.rotation,
        "layers": dict(layers),
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False)

    if args.preview:
        zoom = args.width / max(1.0, page.rect.width)
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
        pix.save(args.preview)
        print(f"Preview saved: {args.preview} ({pix.width}x{pix.height})")

    print(f"Extracted {len(layers)} layers -> {args.out}")
    for name, data in sorted(layers.items(), key=lambda kv: len(kv[1]["s"]), reverse=True)[:25]:
        print(f"  {name}: {len(data['s'])} segments, {len(data['f'])} fills")


if __name__ == "__main__":
    main()
