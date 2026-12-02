#!/usr/bin/env python3
"""
Robust AutoCAD DXF → per-floor JSON extractor (layers, arcs, circles, texts, block inserts).
Requires: pip install ezdxf

Why not ezdxf.virtual_entities()? On real-world drawings with anonymous dynamic blocks (*U…) it can apply the insert
offset twice and throw whole door / furniture blocks ~1 km away. A bbox clip then drops them SILENTLY (a
large share of door arcs and furniture can vanish this way). This script walks nested INSERTs with explicit matrices
(base point → scale → rotation → insert point → OCS mirror → parent) and reports anything that lands far from its
parent block, so a loss can never be silent again.

Usage
  # one plan, raw DXF coords × scale (legacy output, Y not flipped)
  python3 scripts/extract_dxf_layers.py in.dxf out.json [--scale 0.001] [--clip x0,y0,x1,y1]
  # one plan in WORLD frame (+X east, +Z south, metres, origin at --origin): preferred
  python3 scripts/extract_dxf_layers.py in.dxf debug/cad_1F.json --clip x0,y0,x1,y1 --origin ox,oy
  # several storeys drawn side by side in one modelspace (typical DWG): one JSON per floor, all in world frame
  python3 scripts/extract_dxf_layers.py in.dxf debug/ --floors floors.json
      floors.json = { "B1": [x0, y0, x1, y1, ox, oy], "1F": [...], ... }   (raw DXF units; ox, oy = shared datum,
      e.g. the lift-shaft centre, which must be the SAME physical point on every storey)
  # first look at an unknown DWG/DXF: list text clusters + extents to find the plans and the duplicated schemes
  python3 scripts/extract_dxf_layers.py in.dxf --survey

World-frame output (frame = "world"):
  layers[name].s : [[x0, z0, x1, z1], ...]   line segments (arcs / circles / polylines / splines flattened)
  arcs           : [{layer, c:[x,z], r, p0:[x,z], p1:[x,z]}]   swing-door arcs: c = hinge, r = leaf width
  circles        : [{layer, c:[x,z], r}]                         planting, round tables, columns
  texts          : [{text, x, z, layer}]                         room names, 上/下/UP/DN stair arrows, levels
  inserts        : [{layer, name, rot, depth, corners:[[x,z]×4]}] blocks (depth 0–1, 0.15–8 m) with oriented bbox (people, cars,
                                                                 furniture symbols — check names before modelling!)
  clip           : [x0,z0,x1,z1] the frame entities were filtered by (cad_check reports wall ink running into it)
  digest         : {n, sum} segment count + |coord| sum; cad_check errors if the ink was edited after extraction
  stats          : per-layer segment counts + far-flung entity count

Layer 0 drawn by colour: many interior / joinery drawings put the whole plan on layer 0 and tell walls, partitions and
cabinets apart by entity colour only (the named layers may belong to detail drawings beside the plan). Ink whose
effective layer is 0 is therefore written as "0@ACI<n>" (true colour: "0@RGB<hex>"); a notice is printed when that is
most of the floor. Map those layers in data/cal.json "roles" after looking at plot_layers.py output.

Unreadable DXF (LibreDWG output with malformed MESH / other entities): the entity type ezdxf rejects is stripped
from a temporary copy and the load retried; stderr says which types were dropped (3D meshes never matter for plans).
"""
import argparse
import json
import math
import os
import re
import sys
import tempfile
from collections import defaultdict

try:
    import ezdxf
    from ezdxf.math import Matrix44, Vec3
except ImportError:
    print("Error: ezdxf is required. Install with: pip install ezdxf", file=sys.stderr)
    sys.exit(1)


def clean_mtext(s):
    s = re.sub(r"\\P", " ", s)
    s = re.sub(r"\\[A-Za-z][^;]*;", "", s)
    return s.replace("{", "").replace("}", "").strip()


def arc_pts(cx, cy, r, a0, a1, n):
    if a1 < a0:
        a1 += 360
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def load_dxf(path):
    """ezdxf.readfile, stripping entity types it rejects as malformed (LibreDWG MESH etc.) and retrying"""
    dropped, src = [], path
    for _ in range(6):
        try:
            doc = ezdxf.readfile(src)
            if dropped:
                print(f"note: dropped malformed entity types {dropped} to read {path} (not needed for plans)", file=sys.stderr)
            return doc
        except ezdxf.DXFStructureError as ex:
            m = re.match(r"\W*([A-Z_0-9]+) \(#", str(ex))
            if not m or m.group(1) in dropped:
                raise
            dropped.append(m.group(1))
            src = strip_entities(src, set(dropped), path)
    raise SystemExit(f"cannot read {path}")


def strip_entities(src, drop, orig):
    lines = open(src, "r", encoding="utf-8", errors="replace").read().splitlines()
    out, i, n = [], 0, len(lines)
    while i + 1 < n:
        if lines[i].strip() == "0" and lines[i + 1].strip() in drop:
            i += 2
            while i + 1 < n and lines[i].strip() != "0":
                i += 2
            continue
        out += lines[i:i + 2]
        i += 2
    fd, tmp = tempfile.mkstemp(suffix=".dxf", prefix=os.path.basename(orig) + ".")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    return tmp


MIRROR_OCS = Matrix44.scale(-1, 1, -1)    # OCS with extrusion (0,0,-1): x → −x (mirrored blocks / arcs)


def ocs_of(e):
    try:
        return MIRROR_OCS if e.dxf.hasattr("extrusion") and e.dxf.extrusion.z < 0 else None
    except Exception:
        return None


class Floor:
    def __init__(self, name, box, origin, scale, world):
        self.name, self.box, self.origin, self.scale, self.world = name, box, origin, scale, world
        self.layers = defaultdict(lambda: {"s": []})
        self.arcs, self.circles, self.texts, self.inserts = [], [], [], []

    def inside(self, x, y, pad=0.0):
        x0, y0, x1, y1 = self.box
        return x0 - pad <= x <= x1 + pad and y0 - pad <= y <= y1 + pad

    def W(self, x, y):
        s = self.scale
        if self.world:
            ox, oy = self.origin
            return [round((x - ox) * s, 4), round(-(y - oy) * s, 4)]
        return [round(x * s, 4), round(y * s, 4)]

    def dump(self):
        x0, y0, x1, y1 = self.box
        a, b = self.W(x0, y1), self.W(x1, y0)          # world-frame clip box (the frame every entity was filtered by)
        d = {"clip": [min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])],
             "frame": "world" if self.world else "raw", "scale": self.scale, "layers": dict(self.layers),
             "arcs": self.arcs, "circles": self.circles, "texts": self.texts, "inserts": self.inserts}
        if not self.world:
            d["box"] = [v * self.scale for v in self.box]
        d["stats"] = {k: len(v["s"]) for k, v in sorted(self.layers.items(), key=lambda kv: -len(kv[1]["s"]))}
        # integrity stamp: cad_check refuses a CAD JSON whose ink was edited after extraction (deleting inconvenient
        # lines hides missing rooms; change the floor box or cal.json "outside" instead and say why)
        d["digest"] = {"n": sum(len(v["s"]) for v in self.layers.values()),
                       "sum": round(sum(abs(c) for v in self.layers.values() for sg in v["s"] for c in sg), 3)}
        return d


def main():
    ap = argparse.ArgumentParser(description="Extract DXF geometry per floor (robust nested-block transforms)")
    ap.add_argument("dxf")
    ap.add_argument("out", nargs="?", help="output JSON (single plan) or directory (--floors)")
    ap.add_argument("--scale", type=float, default=0.001, help="DXF unit → metres (0.001 for mm drawings)")
    ap.add_argument("--clip", default=None, help="raw DXF bbox x0,y0,x1,y1 of the ONE plan to extract")
    ap.add_argument("--origin", default=None, help="raw DXF point ox,oy → world (0,0); enables world frame")
    ap.add_argument("--floors", default=None, help="JSON {floor: [x0,y0,x1,y1,ox,oy]} → <out>/cad_<floor>.json")
    ap.add_argument("--survey", action="store_true", help="print extents + text clusters, write nothing")
    ap.add_argument("--max-depth", type=int, default=8)
    ap.add_argument("--no-split0", action="store_true", help="keep layer-0 ink as one layer instead of 0@ACI<n>")
    a = ap.parse_args()

    doc = load_dxf(a.dxf)
    try:
        L0COL = doc.layers.get("0").dxf.color
    except Exception:
        L0COL = 7
    msp = doc.modelspace()

    if a.survey:
        xs, ys, texts = [], [], []
        for e in msp:
            try:
                if e.dxftype() in ("TEXT", "MTEXT"):
                    p = e.dxf.insert
                    t = e.dxf.text if e.dxftype() == "TEXT" else e.plain_text()
                    if t and t.strip():
                        texts.append((p.x, p.y, t.strip()[:24]))
                if e.dxftype() == "INSERT" or e.dxftype() == "LINE":
                    p = e.dxf.insert if e.dxftype() == "INSERT" else e.dxf.start
                    xs.append(p.x); ys.append(p.y)
            except Exception:
                pass
        if xs:
            print(f"extents x {min(xs):.0f}..{max(xs):.0f}  y {min(ys):.0f}..{max(ys):.0f}")
        # coarse 10 m clusters of text → where the plans are; repeated room names = duplicated schemes / floors
        cl = defaultdict(list)
        for x, y, t in texts:
            cl[(int(x // 10000), int(y // 10000))].append(t)
        for (i, j), ts in sorted(cl.items(), key=lambda kv: (-kv[0][1], kv[0][0])):
            print(f"  cell x≈{i * 10}–{i * 10 + 10} m, y≈{j * 10}–{j * 10 + 10} m: {len(ts):3d} texts  {' / '.join(ts[:8])}")
        print("→ pick ONE plan per storey, write floors.json, check every storey uses the same datum (lift / stair core).")
        return

    if not a.out:
        ap.error("out is required")
    floors = []
    if a.floors:
        spec = json.load(open(a.floors, encoding="utf-8"))
        for name, v in spec.items():
            floors.append(Floor(name, v[:4], v[4:6], a.scale, True))
    else:
        box = [float(v) for v in a.clip.split(",")] if a.clip else [-1e18, -1e18, 1e18, 1e18]
        origin = [float(v) for v in a.origin.split(",")] if a.origin else None
        floors.append(Floor("plan", box, origin, a.scale, origin is not None))

    far = defaultdict(int)          # entities from a block inserted inside a floor box that landed > 20 m outside it
    remote = []
    far_blk, top = defaultdict(int), [None]                     # sheet-sized blocks drawn far from their own base point (another drawing)

    def floor_at(x, y):
        for F in floors:
            if F.inside(x, y):
                return F
        return None

    def seg(F, lay, p, q):
        F.layers[lay]["s"].append(F.W(p.x, p.y) + F.W(q.x, q.y))

    def emit(e, m, inh, depth, owner, inh_col=None):
        t = e.dxftype()
        lay = e.dxf.layer if e.dxf.hasattr("layer") else "0"
        if lay == "0" and inh:
            lay = inh
        col = e.dxf.get("color", 256)
        if col == 0:                                   # BYBLOCK
            col = inh_col if inh_col is not None else 7
        elif col == 256 and lay == "0":                # BYLAYER on layer 0
            col = inh_col if inh_col is not None else L0COL
        tc = e.dxf.get("true_color", None) if e.dxf.hasattr("true_color") else None
        if lay == "0" and not a.no_split0 and t != "INSERT":
            lay = f"0@RGB{tc:06X}" if tc is not None else f"0@ACI{col}"
        # OCS (extrusion 0,0,−1 = mirrored) applies only to planar entities; LINE / MTEXT / ELLIPSE / SPLINE are WCS
        oc = ocs_of(e) if t in ("ARC", "CIRCLE", "LWPOLYLINE", "POLYLINE", "INSERT", "TEXT") else None
        mm = (oc @ m) if oc is not None else m
        T = lambda x, y, z=0.0: mm.transform(Vec3(x, y, z))

        def place(pts):
            """route each segment to the floor box holding either end (segments outside every box are dropped);
            flag pieces of a block that ended up far from where the block was inserted"""
            hit = None
            for i in range(len(pts) - 1):
                p, q = pts[i], pts[i + 1]
                F = floor_at(p.x, p.y) or floor_at(q.x, q.y)
                if F is None:
                    if owner and not owner.inside(p.x, p.y, 20.0 / a.scale):
                        far[lay] += 1
                        far_blk[top[0]] += 1
                    continue
                seg(F, lay, p, q)
                hit = hit or F
            return hit

        if t == "LINE":
            place([T(e.dxf.start.x, e.dxf.start.y), T(e.dxf.end.x, e.dxf.end.y)])
        elif t in ("LWPOLYLINE", "POLYLINE"):
            try:
                if t == "LWPOLYLINE":
                    pts = [T(p[0], p[1]) for p in e.get_points("xy")]
                    closed = e.closed
                else:
                    pts = [T(v.dxf.location.x, v.dxf.location.y) for v in e.vertices]
                    closed = e.is_closed
            except Exception:
                return
            if len(pts) >= 2:
                place(pts + ([pts[0]] if closed and len(pts) > 2 else []))
        elif t in ("ARC", "CIRCLE"):
            cx, cy, r = e.dxf.center.x, e.dxf.center.y, e.dxf.radius
            a0, a1 = (e.dxf.start_angle, e.dxf.end_angle) if t == "ARC" else (0, 360)
            pts = [T(*p) for p in arc_pts(cx, cy, r, a0, a1, 12 if t == "ARC" else 24)]
            F = place(pts)
            C = T(cx, cy)
            F = F or floor_at(C.x, C.y)
            if F:
                R = (T(cx + r, cy) - C).magnitude * F.scale
                if t == "ARC":
                    F.arcs.append({"layer": lay, "c": F.W(C.x, C.y), "r": round(R, 4),
                                   "p0": F.W(pts[0].x, pts[0].y), "p1": F.W(pts[-1].x, pts[-1].y)})
                else:
                    F.circles.append({"layer": lay, "c": F.W(C.x, C.y), "r": round(R, 4)})
        elif t in ("ELLIPSE", "SPLINE"):
            try:
                pts = [m.transform(Vec3(p)) for p in e.flattening(0.01 / max(a.scale, 1e-9))]
            except Exception:
                return
            if len(pts) >= 2:
                place(pts)
        elif t in ("TEXT", "MTEXT", "ATTRIB"):
            P = T(e.dxf.insert.x, e.dxf.insert.y)
            F = floor_at(P.x, P.y)
            if F:
                s = e.plain_text() if t == "MTEXT" else e.dxf.text
                s = clean_mtext(s or "")
                if s:
                    x, z = F.W(P.x, P.y)
                    F.texts.append({"text": s, "x": x, "z": z, "layer": lay})
        elif t == "INSERT" and depth < a.max_depth:
            try:
                blk = doc.blocks[e.dxf.name]
            except Exception:
                return
            bp = blk.block.dxf.base_point
            loc = (Matrix44.translate(-bp.x, -bp.y, -bp.z)
                   @ Matrix44.scale(e.dxf.get("xscale", 1), e.dxf.get("yscale", 1), e.dxf.get("zscale", 1))
                   @ Matrix44.z_rotate(math.radians(e.dxf.get("rotation", 0)))
                   @ Matrix44.translate(e.dxf.insert.x, e.dxf.insert.y, e.dxf.insert.z))
            if oc is not None:
                loc = loc @ oc
            M2 = loc @ m
            P = M2.transform(Vec3(bp.x, bp.y, bp.z))
            F = floor_at(P.x, P.y)
            own = owner if owner is not None else F      # False = inside a remote sheet block: never flag
            if depth == 0 and F:
                # a whole sheet wrapped in a block whose base point happens to lie in this floor box (content drawn
                # far from the base point by design): its ink belongs to another drawing, not a broken transform
                try:
                    from ezdxf import bbox as ebbox
                    lb = ebbox.extents(blk, fast=True)
                    if lb.has_data:
                        gx = max(lb.extmin.x - bp.x, bp.x - lb.extmax.x, 0)
                        gy = max(lb.extmin.y - bp.y, bp.y - lb.extmax.y, 0)
                        if math.hypot(gx, gy) * a.scale > 20:
                            remote.append(e.dxf.name)
                            own = False
                except Exception:
                    pass
            if depth <= 1 and own is not False:
                # record furniture-sized blocks (top level and one level down) by where their INK is, not where the
                # base point is: many libraries keep the base point at 0,0 far from the symbol
                try:
                    from ezdxf import bbox as ebbox
                    bb = ebbox.extents(blk, fast=True)
                    if bb.has_data:
                        (x0, y0, _), (x1, y1, _) = bb.extmin, bb.extmax
                        cs = [M2.transform(Vec3(px, py, 0)) for px, py in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
                        cx, cy = sum(c.x for c in cs) / 4, sum(c.y for c in cs) / 4
                        Fc = floor_at(cx, cy)
                        diag = math.hypot(cs[2].x - cs[0].x, cs[2].y - cs[0].y) * a.scale
                        if Fc and 0.15 <= diag <= 8:
                            Fc.inserts.append({"layer": lay, "name": e.dxf.name, "rot": round(e.dxf.get("rotation", 0), 2),
                                               "depth": depth, "corners": [Fc.W(c.x, c.y) for c in cs]})
                except Exception:
                    pass
            icol = e.dxf.get("color", 256)
            icol = (inh_col if inh_col is not None else 7) if icol == 0 else ((inh_col if inh_col is not None else L0COL) if icol == 256 and lay == "0" else icol)
            for ch in blk:
                emit(ch, M2, lay, depth + 1, own, icol)
            for att in getattr(e, "attribs", []):
                emit(att, m, lay, depth + 1, own, icol)

    for e in msp:
        top[0] = e.dxf.name if e.dxftype() == "INSERT" else None
        emit(e, Matrix44(), None, 0, None)

    for F in floors:
        path = a.out if not a.floors else os.path.join(a.out, f"cad_{F.name}.json")
        if a.floors:
            os.makedirs(a.out, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(F.dump(), f, ensure_ascii=False)
        top = sorted(F.layers.items(), key=lambda kv: -len(kv[1]["s"]))[:14]
        print(f"[{F.name}] → {path}: {len(F.layers)} layers, {len(F.arcs)} arcs, {len(F.circles)} circles, "
              f"{len(F.texts)} texts, {len(F.inserts)} blocks")
        for name, d in top:
            print(f"    {name}: {len(d['s'])}")
        tot = sum(len(d["s"]) for d in F.layers.values()) or 1
        l0 = sum(len(d["s"]) for k, d in F.layers.items() if k.startswith("0@"))
        if l0 / tot > 0.3:
            print(f"NOTE [{F.name}]: {l0 * 100 // tot} % of the ink is on layer 0, split by colour into 0@ACI<n> layers. "
                  f"Run plot_layers.py on this JSON, decide which colour is wall / partition / cabinet / door, and map them "
                  f"in data/cal.json \"roles\" — default name patterns will not find them.", file=sys.stderr)
    if remote:
        print(f"info: {len(remote)} sheet-sized block(s) inserted inside a floor box but drawn > 20 m from their base "
              f"point ({', '.join(sorted(set(remote))[:6])}): treated as other drawings, their ink is ignored here",
              file=sys.stderr)
    if far:
        print("WARNING: block contents landed > 20 m away from their insert point (broken block transform):",
              dict(far), "by top-level block:", dict(sorted(far_blk.items(), key=lambda kv: -kv[1])[:8]), file=sys.stderr)


if __name__ == "__main__":
    main()
