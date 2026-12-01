#!/usr/bin/env node
// CAD swing-door arcs → floors[F].doors entries (swing / double), with the opening direction read mechanically.
// Never set "open: ±90" by eye: even strong models flip it (627: 6 of 9 swing doors opened to the wrong side until the
// CAD arc was compared). Convention used by components.js:
//   swing  { hinge, jamb, open }   hinge = arc centre, jamb = closed-leaf tip (in the wall line), open = signed degrees
//                                  from the closed leaf to the open leaf in world atan2(z, x) (+X east, +Z south)
//   double { hinge, other, open }  the two hinges; open applies to `hinge`, the other leaf mirrors it
// Which arc end is "closed": the one lying in the wall opening (wall faces continue on its line, the span itself is free
// of wall). Leaf-line counting is only a fallback: CAD door blocks draw frames / leaves inconsistently.
//
// Usage: node scripts/doors_from_cad.mjs debug/cad_1F.json [--floor 1F] [--rmin 0.45] [--rmax 1.3] [--layer 门|DOOR]
//        (world-frame CAD JSON from extract_dxf_layers.py --origin / --floors). Prints JSON; paste/merge into
//        build_data.mjs, then add ids, h (leaf height) and mat. Ambiguous arcs are listed for manual reading.
import fs from 'fs';
import { wallScore } from './door_sense.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const file = argv[0];
if (!file) { console.error('Usage: node scripts/doors_from_cad.mjs debug/cad_<F>.json [--floor F]'); process.exit(2); }
const C = JSON.parse(fs.readFileSync(file, 'utf8'));
if (C.frame !== 'world') console.error('warning: CAD JSON is not in world frame — coordinates will be raw');
const LAYER = new RegExp(opt('layer', '门|DOOR'), 'i'), RMIN = +opt('rmin', 0.45), RMAX = +opt('rmax', 1.3);
const FL = opt('floor', (file.match(/cad2?_([^.]+)\.json$/) || [])[1] || 'F');
const r3 = v => Math.round(v * 1000) / 1000;
const D = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const ang = (c, p) => Math.atan2(p[1] - c[1], p[0] - c[0]);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const snap = deg => Math.abs(Math.abs(deg) - 90) <= 10 ? Math.sign(deg) * 90 : Math.round(deg);   // CAD arcs are ~90°

const doorSegs = Object.entries(C.layers || {}).filter(([k]) => LAYER.test(k)).flatMap(([, v]) => v.s);
const wallSegs = Object.entries(C.layers || {}).filter(([k]) => /墙|WALL|柱|COLU/i.test(k) && !/填充|HATCH/i.test(k)).flatMap(([, v]) => v.s);
const arcs = (C.arcs || []).filter(a => LAYER.test(a.layer) && a.r >= RMIN && a.r <= RMAX);

// leaf lines at an arc end: door-layer lines starting at the hinge and ending at that arc end (a leaf is usually drawn
// as a thin rectangle = 2+ lines; the frame/jamb line on the closed side is usually 1 line or none)
const leafAt = (a, end) => doorSegs.filter(s => {
  const A = [s[0], s[1]], B = [s[2], s[3]], [n, f] = D(A, a.c) < D(B, a.c) ? [A, B] : [B, A];
  return D(n, a.c) < 0.1 && Math.abs(D(f, a.c) - a.r) < 0.1 && Math.abs(wrap(ang(a.c, f) - ang(a.c, end))) < 0.15;
}).length;
const out = [], ambiguous = [], used = new Set();
const items = arcs.map((a, idx) => {
  const W0 = wallScore(a.c, a.p0, wallSegs), W1 = wallScore(a.c, a.p1, wallSegs);
  let openEnd = null, closedEnd = null, how = `wall line ${W0}/${W1}`;
  if (W0 !== W1) [closedEnd, openEnd] = W0 > W1 ? [a.p0, a.p1] : [a.p1, a.p0];
  else {                                    // fall back to the drawn leaf (thin rectangle = more lines at the open end)
    const L0 = leafAt(a, a.p0), L1 = leafAt(a, a.p1); how = `leaf lines ${L0}/${L1} (wall test tied — CHECK)`;
    if (L0 !== L1) [openEnd, closedEnd] = L0 > L1 ? [a.p0, a.p1] : [a.p1, a.p0];
  }
  return { idx, a, openEnd, closedEnd, how };
});
// pair double doors: two arcs whose closed tips meet
for (const A of items) for (const B of items) {
  if (A.idx >= B.idx || used.has(A.idx) || used.has(B.idx) || !A.closedEnd || !B.closedEnd) continue;
  if (D(A.closedEnd, B.closedEnd) < 0.12 && Math.abs(A.a.r - B.a.r) < 0.15) {
    const aC = ang(A.a.c, A.closedEnd), aO = ang(A.a.c, A.openEnd);
    out.push({ id: `${FL.toLowerCase()}-d${out.length + 1}`, kind: 'double', hinge: A.a.c.map(r3), other: B.a.c.map(r3), h: 2.2, open: snap(wrap(aO - aC) * 180 / Math.PI), _from: 'paired arcs' });
    used.add(A.idx); used.add(B.idx);
  }
}
for (const it of items) {
  if (used.has(it.idx)) continue;
  if (!it.closedEnd) { ambiguous.push({ c: it.a.c, r: it.a.r, p0: it.a.p0, p1: it.a.p1 }); continue; }
  const aC = ang(it.a.c, it.closedEnd), aO = ang(it.a.c, it.openEnd);
  out.push({ id: `${FL.toLowerCase()}-d${out.length + 1}`, kind: 'swing', hinge: it.a.c.map(r3), jamb: it.closedEnd.map(r3), h: 2.2, open: snap(wrap(aO - aC) * 180 / Math.PI), _from: it.how });
}
console.log(JSON.stringify({ floor: FL, doors: out, ambiguous }, null, 1));
if (ambiguous.length) console.error(`${ambiguous.length} arc(s) ambiguous: read them on the plan (which arc end has the leaf line?)`);
