// Stairs. 'art': sculptural helical stair with a smooth soffit and solid ribbon balustrades (the 1F–3F art stair).
// 'spiral': compact helical stair. 'u': two flights and a landing inside a rectangular core.
//
// Three meshes per stair group:
//   'stair-body'      soffit + balustrades (smooth normals, casts and receives the sun shadow)
//   'stair-tread'     treads + risers: flat-faceted, exact +Y tread normals and exact horizontal riser normals (never
//                     averaged across the 90° nosing), closed against the soffit / balustrades. Neither casts nor receives
//                     the sun shadow: a 2048² map over the whole site is ~9 cm per texel, far coarser than a 16.5 cm rise,
//                     and would only paint acne / streaks across individual steps.
//   'stair-ao-proxy'  invisible smooth ramp through the tread centres. app.js swaps it in for the treads during the GTAO
//                     normal/depth pass, so screen-space AO sees one clean surface instead of 29 tread/riser corners.
// Every vertex carries nlAnchor (xz of one point on the stair): the night light samples its room there once, so the whole
// stair is lit evenly instead of picking up the floor bake across the void edge.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Indexed quad strip mesh (row i to row i+1) with smooth vertex normals and guaranteed outward winding.
// When flip=true (negative angular sweep), triangle winding is reversed so normals stay outward.
function strip(pts, flip = false) {
  const rows = pts.length, cols = pts[0].length;
  const pos = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) pos.push(...pts[i][j]);
  const idx = [];
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) {
    const a = i * cols + j, b = a + 1, c = (i + 1) * cols + j, d = c + 1;
    if (flip) idx.push(a, b, c, b, d, c);
    else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}
const box = (x0, y0, z0, x1, y1, z1) => { const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); g.deleteAttribute('uv'); return g.toNonIndexed(); };

// Triangle soup with explicit normals. Each triangle's winding is made to agree with its normals, so a face is
// front-facing exactly from the side its normal points to (single-sided materials, no flipped shading).
class Soup {
  constructor() { this.p = []; this.n = []; }
  tri(a, b, c, na, nb = na, nc = na) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * (na[0] + nb[0] + nc[0]) + cy * (na[1] + nb[1] + nc[1]) + cz * (na[2] + nb[2] + nc[2]) < 0) { [b, c] = [c, b]; [nb, nc] = [nc, nb]; }
    this.p.push(...a, ...b, ...c); this.n.push(...na, ...nb, ...nc);
  }
  quad(a, b, c, d, na, nb = na, nc = na, nd = na) { this.tri(a, b, c, na, nb, nc); this.tri(a, c, d, na, nc, nd); }
  geo() {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    return g;
  }
}
const UP = [0, 1, 0];

function helix(st, y0, H, sculpt) {
  const { c: [cx, cz], r0, r1 } = st, turn = st.turn || 1, a0 = st.start || 0;
  // dir: +1 = angle grows going up (clockwise in plan, north up), -1 = counter-clockwise
  const n = Math.max(12, Math.round(H / 0.165)), seg = n * 4, sweep = (st.dir || 1) * turn * Math.PI * 2;
  const flip = sweep < 0, rise = H / n;
  const ang = t => a0 + t * sweep;
  const P = (r, t, y) => [cx + Math.cos(ang(t)) * r, y, cz + Math.sin(ang(t)) * r];
  const radial = (t, s) => [Math.cos(ang(t)) * s, 0, Math.sin(ang(t)) * s];
  const down = t => { const a = ang(t), k = -Math.sign(sweep); return [-Math.sin(a) * k, 0, Math.cos(a) * k]; };   // riser normal: faces the steps below
  const yAt = t => y0 + t * H;
  const th = sculpt ? 0.32 : 0.18;
  const parts = { body: [], tread: [], proxy: [] };
  // steps: flat tread (+Y) + flat riser (horizontal, facing down-stair), each spanning [r0, r1] exactly
  const T = new Soup(), sides = new Soup(), NN = 4;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, yt = y0 + (i + 1) * rise, yb = yt - rise;
    for (let k = 0; k < NN; k++) {
      const ta = t0 + (t1 - t0) * k / NN, tb = t0 + (t1 - t0) * (k + 1) / NN;
      T.quad(P(r0, ta, yt), P(r1, ta, yt), P(r1, tb, yt), P(r0, tb, yt), UP);
      // compact stair: close the inner edge of each step down to the soffit (the sculptural one is closed by its ribbons)
      if (!sculpt) { const na = radial(ta, -1), nb = radial(tb, -1); sides.quad(P(r0, ta, yAt(ta) - th), P(r0, tb, yAt(tb) - th), P(r0, tb, yt), P(r0, ta, yt), na, nb, nb, na); }
    }
    T.quad(P(r0, t0, yb), P(r1, t0, yb), P(r1, t0, yt), P(r0, t0, yt), down(t0));
  }
  parts.tread.push(T.geo());
  // smooth helicoid soffit under the steps [r0, r1]
  const rowsB = [];
  for (let s = 0; s <= seg; s++) {
    const t = s / seg, y = yAt(t) - th;
    rowsB.push([P(r1, t, y), P(r0, t, y)]);
  }
  parts.body.push(strip(rowsB, flip));
  // end caps for stair body at bottom (t=0) and top (t=1)
  parts.body.push(strip([[P(r0, 0, y0 - th), P(r1, 0, y0 - th)], [P(r0, 0, y0), P(r1, 0, y0)]], flip));
  parts.body.push(strip([[P(r1, 1, y0 + H - th), P(r0, 1, y0 + H - th)], [P(r1, 1, y0 + H), P(r0, 1, y0 + H)]], flip));
  // watertight sculptural balustrades [rIn, rOut] (zero overlap with treads or soffit)
  const rail = (rIn, rOut, h) => {
    const top = [], bot = [], inS = [], outS = [];
    for (let s = 0; s <= seg; s++) {
      const t = s / seg, yb = yAt(t) - th, yt = yAt(t) + h;
      inS.push([P(rIn, t, yb), P(rIn, t, yt)]);
      outS.push([P(rOut, t, yt), P(rOut, t, yb)]);
      top.push([P(rIn, t, yt), P(rOut, t, yt)]);
      bot.push([P(rOut, t, yb), P(rIn, t, yb)]);
    }
    parts.body.push(strip(inS, flip), strip(outS, flip), strip(top, flip), strip(bot, flip));
    // start & end caps
    parts.body.push(strip([[P(rIn, 0, y0 - th), P(rOut, 0, y0 - th)], [P(rIn, 0, y0 + h), P(rOut, 0, y0 + h)]], flip));
    parts.body.push(strip([[P(rOut, 1, y0 + H - th), P(rIn, 1, y0 + H - th)], [P(rOut, 1, y0 + H + h), P(rIn, 1, y0 + H + h)]], flip));
  };
  if (sculpt) {
    rail(r1, r1 + 0.1, 1.0);
    rail(r0 - 0.1, r0, 0.95);
  } else {
    const g = sides.geo(); if (g) parts.body.push(g);
    rail(r1, r1 + 0.04, 0.95);
  }
  // AO proxy: smooth ramp through the centre of every tread (exactly the tread height there), up-facing
  const A = new Soup();
  for (let s = 0; s < seg; s++) {
    const ta = s / seg, tb = (s + 1) / seg, ya = yAt(ta) + rise / 2, yb = yAt(tb) + rise / 2;
    A.quad(P(r0, ta, ya), P(r1, ta, ya), P(r1, tb, yb), P(r0, tb, yb), UP);
  }
  parts.proxy.push(A.geo());
  parts.anchor = [cx + Math.cos(ang(0.5)) * (r0 + r1) / 2, cz + Math.sin(ang(0.5)) * (r0 + r1) / 2];
  return parts;
}

function uStair(st, y0, H) {
  const [x0, z0, x1, z1] = st.rect, parts = { body: [], tread: [], proxy: [] };
  const wx = x1 - x0, landD = 1.25, n2 = Math.max(6, Math.round(H / 2 / 0.165)), rise = H / 2 / n2;
  const run = (z1 - z0 - landD) / n2, northLanding = (st.landing || 'n') === 'n';
  const xm = (x0 + x1) / 2;
  // flight 1 (east half) climbs toward the landing; flight 2 (west half) climbs back
  for (let i = 0; i < n2; i++) {
    const ya = y0 + (i + 1) * rise, yb = y0 + H / 2 + (i + 1) * rise;
    if (northLanding) {
      const za = z1 - (i + 1) * run, zb = z0 + landD + i * run;
      parts.tread.push(box(xm + 0.05, ya - 0.22, za, x1 - 0.02, ya, za + run + 0.02));
      parts.tread.push(box(x0 + 0.02, yb - 0.22, zb, xm - 0.05, yb, zb + run + 0.02));
    }
  }
  const landY = y0 + H / 2;
  parts.tread.push(box(x0 + 0.02, landY - 0.22, z0 + 0.02, x1 - 0.02, landY, z0 + landD));
  // sloped soffits (facing downward)
  const slab = (xa, xb, za, ya, zb, yb) => strip([[[xa, ya - 0.24, za], [xb, ya - 0.24, za]], [[xa, yb - 0.24, zb], [xb, yb - 0.24, zb]]], zb > za);
  parts.body.push(slab(xm + 0.05, x1 - 0.02, z1, y0, z0 + landD, landY));
  parts.body.push(slab(x0 + 0.02, xm - 0.05, z0 + landD, landY, z1, y0 + H));
  parts.body.push(box(xm - 0.05, y0, z0 + landD + 0.2, xm + 0.05, y0 + H * 0.55, z1 - 0.1));    // spine wall
  // AO proxy: one ramp per flight through the tread centres + the landing
  const A = new Soup(), zL = z0 + landD;
  A.quad([xm + 0.05, y0 + rise / 2, z1], [x1 - 0.02, y0 + rise / 2, z1], [x1 - 0.02, landY + rise / 2, zL], [xm + 0.05, landY + rise / 2, zL], UP);
  A.quad([x0 + 0.02, landY + rise / 2, zL], [xm - 0.05, landY + rise / 2, zL], [xm - 0.05, y0 + H + rise / 2, z1], [x0 + 0.02, y0 + H + rise / 2, z1], UP);
  A.quad([x0 + 0.02, landY, z0 + 0.02], [x1 - 0.02, landY, z0 + 0.02], [x1 - 0.02, landY, zL], [x0 + 0.02, landY, zL], UP);
  parts.proxy.push(A.geo());
  parts.anchor = [xm, (z0 + z1) / 2];
  return parts;
}

// only position + normal (+ the night-light anchor) survive the merge; every part is non-indexed
function prep(g, anchor) {
  if (!g) return null;
  if (g.index) g = g.toNonIndexed();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count, a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { a[i * 2] = anchor[0]; a[i * 2 + 1] = anchor[1]; }
  g.setAttribute('nlAnchor', new THREE.Float32BufferAttribute(a, 2));
  return g;
}
let PROXY_MAT = null;
export function buildStairs(list, y0, H, mats) {
  const body = [], tread = [], proxy = [];
  for (const st of list) {
    const p = st.type === 'u' ? uStair(st, y0, H) : helix(st, y0, H, st.type === 'art');
    for (const [src, dst] of [[p.body, body], [p.tread, tread], [p.proxy, proxy]]) for (const g of src) { const q = prep(g, p.anchor); if (q) dst.push(q); }
  }
  const g = new THREE.Group();
  // smooth normals of the strips and the exact flat normals of the steps are kept (never recomputed after merging)
  const mk = (arr, m, name, cast, recv) => {
    if (!arr.length) return null;
    const mesh = new THREE.Mesh(mergeGeometries(arr), m);
    mesh.name = name; mesh.castShadow = cast; mesh.receiveShadow = recv;
    g.add(mesh); return mesh;
  };
  mk(body, mats.plaster, 'stair-body', true, true);
  mk(tread, mats.tread || mats.plaster, 'stair-tread', false, false);
  if (!PROXY_MAT) PROXY_MAT = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const px = mk(proxy, PROXY_MAT, 'stair-ao-proxy', false, false);
  if (px) { px.visible = false; px.userData.aoProxy = true; }
  return g;
}
export function stairMaterials() {
  const m = {
    plaster: new THREE.MeshStandardMaterial({ color: 0xf7f6f4, roughness: 0.62 }),
    tread: new THREE.MeshPhysicalMaterial({ color: 0xfaf9f7, roughness: 0.52, sheen: 0.22, sheenRoughness: 0.55, sheenColor: 0xfff3e4 }),
  };
  for (const k in m) { m[k].userData.base = 1; m[k].userData.baseT = false; }
  return m;
}
