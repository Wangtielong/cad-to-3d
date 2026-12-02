#!/usr/bin/env python3
"""
1:1 CAD-Vector vs data/white.json Overlay Verification Tool (Hard Gate before 3D rendering).

Renders the generated data/white.json plan (walls in Klein blue, glazing in cyan, doors in orange,
furniture OBBs with orientation arrows in magenta, outdoor terrace in olive) directly on top of
the original CAD vectors (in translucent charcoal), highlighting any out-of-bounds furniture in red.

Usage:
  python3 scripts/overlay_check.py data/white.json out_overlay.png [--floor 1F] [--cad cad_1f.json] [--origin x,y] [--scale 0.001] [--flip-y]
"""
import argparse
import json
import math
import sys


def pip(loop, x, z):
    c = False
    n = len(loop)
    j = n - 1
    for i in range(n):
        xi, zi = loop[i]
        xj, zj = loop[j]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi):
            c = not c
        j = i
    return c


def in_loops(loops, x, z):
    inside = False
    for L in loops or []:
        if pip(L, x, z):
            inside = not inside
    return inside


def main():
    ap = argparse.ArgumentParser(description="1:1 CAD vs white.json plan overlay check")
    ap.add_argument("white_json", help="Path to data/white.json")
    ap.add_argument("out_png", help="Output PNG path")
    ap.add_argument("--floor", default=None, help="Floor key (default: first floor)")
    ap.add_argument("--cad", default=None, help="Optional extracted CAD JSON (from extract_dxf_layers.py or extract_pdf_vectors.py)")
    ap.add_argument("--origin", default="0,0", help="CAD origin in CAD units (x,y) mapped to world (0,0)")
    ap.add_argument("--cad-scale", type=float, default=1.0, help="Multiplier from CAD JSON coords to metres (1.0 if already metres)")
    ap.add_argument("--flip-y", action="store_true", help="Flip CAD Y to world Z (z = -(y - oy)*s, standard for DXF Y-up)")
    ap.add_argument("--cad-layers", default="", help="Comma-separated CAD layer filter (default: all)")
    args = ap.parse_args()

    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        from matplotlib.collections import LineCollection
        from matplotlib.patches import Polygon as MPoly
    except ImportError:
        print("Error: matplotlib is required. Install with: pip install matplotlib", file=sys.stderr)
        sys.exit(1)

    data = json.load(open(args.white_json, "r", encoding="utf-8"))
    floor_key = args.floor or next(iter(data["floors"].keys()))
    F = data["floors"][floor_key]
    S = data.get("site") or {}

    fig, ax = plt.subplots(figsize=(14, 11), dpi=180)
    ax.set_facecolor("#f8f8f7")

    xs, zs = [], []
    for L in F.get("slab", []) + F.get("walls", []):
        for p in L:
            xs.append(p[0]); zs.append(p[1])
    for L in S.get("terrace", []) + S.get("deck", []) + S.get("paving", []) + S.get("boundary", []):
        for p in L:
            xs.append(p[0]); zs.append(p[1])

    # 1. Optional CAD vector underlay
    if args.cad:
        cad = json.load(open(args.cad, "r", encoding="utf-8"))
        ox, oy = [float(v) for v in args.origin.split(",")]
        sc = args.cad_scale
        if cad.get("frame") == "world":          # extract_dxf_layers.py --origin/--floors output: already world metres
            ox, oy, sc, args.flip_y = 0.0, 0.0, 1.0, False
        want = {s.strip() for s in args.cad_layers.split(",") if s.strip()}
        segs = []
        bx0, bx1 = (min(xs) - 2, max(xs) + 2) if xs else (-1e9, 1e9)
        bz0, bz1 = (min(zs) - 2, max(zs) + 2) if zs else (-1e9, 1e9)
        for lname, ldata in cad.get("layers", {}).items():
            if want and lname not in want:
                continue
            for s in ldata.get("s", []):
                ax0 = (s[0] - ox) * sc
                az0 = (-(s[1] - oy) if args.flip_y else (s[1] - oy)) * sc
                ax1 = (s[2] - ox) * sc
                az1 = (-(s[3] - oy) if args.flip_y else (s[3] - oy)) * sc
                if max(ax0, ax1) < bx0 or min(ax0, ax1) > bx1 or max(az0, az1) < bz0 or min(az0, az1) > bz1:
                    continue
                segs.append([(ax0, az0), (ax1, az1)])
        if segs:
            lc = LineCollection(segs, colors="#222222", linewidths=0.45, alpha=0.45, zorder=1)
            ax.add_collection(lc)

    # 2. Site terrace / deck / paving
    for key, col in [("terrace", "#b8c4a8"), ("deck", "#d6cfc2"), ("paving", "#dcd9d2")]:
        for L in S.get(key, []):
            ax.add_patch(MPoly(L, closed=True, facecolor=col, edgecolor="#6c7a5c", lw=0.8, ls="--", alpha=0.45, zorder=2))

    # 3. Inner floor & walls
    for L in F.get("inner", []):
        ax.add_patch(MPoly(L, closed=True, facecolor="#e8eef8", edgecolor="#4d70b8", lw=0.7, alpha=0.35, zorder=3))
    for L in F.get("walls", []):
        ax.add_patch(MPoly(L, closed=True, facecolor="#002FA7", edgecolor="#001b66", lw=0.6, alpha=0.55, zorder=4))

    # 4. Glazing & windows & glass partitions
    for g in F.get("glass", []):
        if isinstance(g, list) and len(g) >= 4:
            ax.plot([g[0], g[2]], [g[1], g[3]], color="#00a8c6", lw=2.4, zorder=5)
    for w in F.get("windows", []):
        if "a" in w and "b" in w:
            ax.plot([w["a"][0], w["b"][0]], [w["a"][1], w["b"][1]], color="#00a8c6", lw=2.8, zorder=5)
    for gp in F.get("glassPartitions", []):
        if len(gp) >= 4:
            ax.plot([gp[0], gp[2]], [gp[1], gp[3]], color="#38bdf8", lw=1.6, ls=":", zorder=5)

    # 5. Doors & curtains
    for d in F.get("doors", []):
        a = d.get("hinge") or d.get("from") or d.get("a")
        b = d.get("other") or d.get("jamb") or d.get("to") or d.get("b")
        if a and b:
            ax.plot([a[0], b[0]], [a[1], b[1]], color="#ea580c", lw=2.2, zorder=6)
        elif d.get("hinge") and "width" in d and "angleClosed" in d:
            hx, hz = d["hinge"]
            ex = hx + math.cos(d["angleClosed"]) * d["width"]
            ez = hz + math.sin(d["angleClosed"]) * d["width"]
            ax.plot([hx, ex], [hz, ez], color="#ea580c", lw=2.2, zorder=6)
    # 5b. Door motion: swing doors draw their OPEN leaf + swing arc (must match the CAD arc), sliding doors an arrow
    #     per moving leaf in their travel direction (must stay inside the opening)
    for d in F.get("doors", []):
        k = d.get("kind")
        if k == "swing" and d.get("hinge") and d.get("jamb"):
            hx, hz = d["hinge"]; jx, jz = d["jamb"]
            w = math.hypot(jx - hx, jz - hz); a0 = math.atan2(jz - hz, jx - hx)
            a1 = a0 + math.radians(d.get("open", 95))
            pts = [(hx + w * math.cos(a0 + (a1 - a0) * i / 16), hz + w * math.sin(a0 + (a1 - a0) * i / 16)) for i in range(17)]
            ax.plot([p[0] for p in pts], [p[1] for p in pts], color="#ea580c", lw=1.0, ls="--", zorder=6)
            ax.plot([hx, pts[-1][0]], [hz, pts[-1][1]], color="#ea580c", lw=1.6, zorder=6)
        elif k == "double" and d.get("hinge") and d.get("other"):
            (ax_, az_), (bx_, bz_) = d["hinge"], d["other"]
            mx, mz = (ax_ + bx_) / 2, (az_ + bz_) / 2
            for (hx, hz), sg in (((ax_, az_), 1), ((bx_, bz_), -1)):
                w = math.hypot(mx - hx, mz - hz); a0 = math.atan2(mz - hz, mx - hx); a1 = a0 + sg * math.radians(d.get("open", 95))
                ax.plot([hx, hx + w * math.cos(a1)], [hz, hz + w * math.sin(a1)], color="#ea580c", lw=1.6, zorder=6)
        elif k in ("slide", "pocket") and (d.get("from") or d.get("a")):
            a = d.get("from") or d.get("a"); b = d.get("to") or d.get("b")
            L = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
            u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L); dr = d.get("dir") or u
            n = d.get("leaves", d.get("panels", 2)); tr = d.get("travel", L / max(n, 1) * 0.85)
            toEnd = dr[0] * u[0] + dr[1] * u[1] < 0
            for i in range(n):
                kk = (n - 1 - i) if toEnd else i
                if n >= 2 and kk == 0:
                    continue
                c0 = (a[0] + u[0] * (i + 0.5) * L / n, a[1] + u[1] * (i + 0.5) * L / n)
                mult = kk / max(1, n - 1) if n >= 2 else 1
                ex, ez = c0[0] - dr[0] * tr * mult, c0[1] - dr[1] * tr * mult
                ok = k == "pocket" or -0.05 <= (ex - a[0]) * u[0] + (ez - a[1]) * u[1] <= L + 0.05   # pocket leaf parks inside the wall
                ax.annotate("", xy=(ex, ez), xytext=c0, arrowprops=dict(arrowstyle="->", color="#ea580c" if ok else "#e11d48", lw=1.2), zorder=8)
                if not ok:
                    ax.plot(ex, ez, "x", color="#e11d48", ms=9, mew=2, zorder=9)

    # 5c. Stairs ('treads'): step polygons numbered along the walking line (1 = first step up from this floor)
    for st in F.get("stairs", []):
        if st.get("type") != "treads":
            continue
        for s in st.get("steps", []):
            P = s["poly"]
            ax.add_patch(MPoly(P, closed=True, facecolor="#fde68a", edgecolor="#92400e", lw=0.5, alpha=0.6, zorder=5))
            cx = sum(p[0] for p in P) / len(P); cz = sum(p[1] for p in P) / len(P)
            ax.text(cx, cz, str(s["i"]), fontsize=5, ha="center", va="center", color="#7c2d12", zorder=9)
        for line in st.get("rails", []):
            ax.plot([p[0] for p in line], [p[1] for p in line], color="#7c2d12", lw=1.0, zorder=6)

    for c in F.get("curtains", []):
        ax.plot([c["a"][0], c["b"][0]], [c["a"][1], c["b"][1]], color="#9333ea", lw=1.8, ls="--", zorder=6)

    # 6. Furniture OBBs + orientation arrow + out-of-bounds red alert
    outdoor_sets = [S.get("terrace", []), S.get("deck", []), S.get("paving", [])]
    bad = 0
    for item in F.get("furniture", []):
        t, x, z, L, W, ang = item[:6]
        back = item[6] if len(item) > 6 else 1
        ca, sa = math.cos(ang), math.sin(ang)
        hl, hw = L / 2, W / 2
        corners = [
            (x + u * ca - v * sa, z + u * sa + v * ca)
            for u, v in [(-hl, -hw), (hl, -hw), (hl, hw), (-hl, hw)]
        ]
        ok = (
            in_loops(F.get("inner", []), x, z)
            or in_loops(F.get("slab", []), x, z)
            or any(in_loops(s, x, z) for s in outdoor_sets)
        )
        if not ok:
            bad += 1
        col = "#e11d48" if not ok else "#c026d3"
        ax.add_patch(MPoly(corners, closed=True, facecolor=col, edgecolor=col, lw=0.9, alpha=0.22 if ok else 0.55, zorder=7))
        # orientation arrow (headboard/back direction)
        if t in ("bed", "sofa", "sectional", "armchair", "lounger", "toilet"):
            if t == "bed":
                ax.annotate("", xy=(x + back * hl * 0.7 * ca, z + back * hl * 0.7 * sa), xytext=(x, z),
                            arrowprops=dict(arrowstyle="->", color="#9f1239", lw=1.1), zorder=8)
            else:
                ax.annotate("", xy=(x - back * hw * 0.8 * sa, z + back * hw * 0.8 * ca), xytext=(x, z),
                            arrowprops=dict(arrowstyle="->", color="#9f1239", lw=1.1), zorder=8)

    # 7. Trees (if any)
    for tr in S.get("trees", []):
        tx, tz = (tr[0], tr[1]) if isinstance(tr, list) else (tr["x"], tr["z"])
        ax.plot(tx, tz, marker="o", markersize=8, color="#4d7c0f", markerfacecolor="#bef264", zorder=8)

    # World +Z is south (downward on architectural plan), so invert Y axis!
    ax.set_aspect("equal", adjustable="box")
    ax.invert_yaxis()
    if xs and zs:
        pad = 1.5
        ax.set_xlim(min(xs) - pad, max(xs) + pad)
        ax.set_ylim(max(zs) + pad, min(zs) - pad)
    ax.grid(True, linestyle=":", alpha=0.35)
    typo = (data.get("meta") or {}).get("typology", "UNKNOWN")
    title = f"1:1 Overlay Check · {floor_key} · typology={typo} · walls={len(F.get('walls',[]))} furn={len(F.get('furniture',[]))} out_of_bounds={bad}"
    ax.set_title(title, fontsize=11, pad=10)
    ax.set_xlabel("+X East (m)")
    ax.set_ylabel("+Z South (m)")
    fig.tight_layout()
    fig.savefig(args.out_png, dpi=180)
    plt.close(fig)
    print(f"Saved {args.out_png} ({title})")


if __name__ == "__main__":
    main()
