// White-model geometry: one white for architecture, one for furniture, Klein blue for the section cut.
// Everything is MeshStandard / MeshPhysical so the path tracer can render it as-is.
import * as THREE from 'three';
import { extrude, flat, bar, box, merge, shapeWithHoles } from '../geo.js';
import { flowLines, figures } from './graphics.js';
import { buildStairs } from '../stairs.js';
import { treeGeometry } from '../trees.js';
import { speckleTexture, halftoneTexture } from './env.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const KLEIN = '#002FA7';
export const DOT = 0.06;                                      // halftone dot pitch on the section cut (m)

export function materials() {
  const M = {
    white: new THREE.MeshStandardMaterial({ color: '#f8f8f7', roughness: 0.86 }),
    floor: new THREE.MeshStandardMaterial({ color: '#d9d9d7', roughness: 0.32, emissive: '#ffb878', emissiveIntensity: 0 }),
    furn: new THREE.MeshStandardMaterial({ color: '#fbfbfb', roughness: 0.72 }),
    frame: new THREE.MeshStandardMaterial({ color: '#eeeeee', roughness: 0.45 }),
    blue: new THREE.MeshStandardMaterial({ color: KLEIN, roughness: 0.55 }),
    cut: new THREE.MeshStandardMaterial({ color: '#ffffff', map: halftoneTexture({ cover: 0.34 }), roughness: 0.8 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#dde4e6', transmission: 0, transparent: true, opacity: 0.14, depthWrite: false, roughness: 0.03, ior: 1.45, thickness: 0.02, envMapIntensity: 1.2, side: THREE.DoubleSide, emissive: '#ffb36b', emissiveIntensity: 0 }),
    ground: new THREE.MeshStandardMaterial({ color: '#ffffff', map: speckleTexture('#e5e5e4'), roughness: 0.95 }),
    tree: new THREE.MeshStandardMaterial({ color: '#e8e7e3', roughness: 0.8 }),      // pale warm armature under the foliage
    // art stair: refined matte architectural plaster for the soffit / ribbons, a slightly brighter honed stone for the
    // treads with a faint warm sheen, so the steps read crisp and spotless under sky light and step LEDs alike
    stair: new THREE.MeshStandardMaterial({ color: '#f7f6f4', roughness: 0.62 }),
    tread: new THREE.MeshPhysicalMaterial({ color: '#faf9f7', roughness: 0.52, sheen: 0.22, sheenRoughness: 0.55, sheenColor: '#fff3e4' }),
    // Step 5 · Craft #4: translucent pale celadon-grey mirror water over a recessed slate-grey stone basin
    water: new THREE.MeshPhysicalMaterial({ color: '#c7d6db', roughness: 0.04, envMapIntensity: 1.5, transparent: true, opacity: 0.72 }),
    pave: new THREE.MeshStandardMaterial({ color: '#f7f7f6', roughness: 0.55 }),
    earth: new THREE.MeshStandardMaterial({ color: '#e6e6e4', roughness: 0.95 }),
    shrub: new THREE.MeshStandardMaterial({ color: '#f6f6f5', roughness: 0.9 }),
  };
  M.cut.map.repeat.set(1 / (12 * DOT), 1 / (12 * DOT));
  M.ground.map.repeat.set(400, 400);
  return M;
}

const mesh = (geo, mat, { cast = true, recv = true, name } = {}) => { if (!geo) return null; const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = recv; if (name) m.name = name; return m; };

// ---------- Step 5 · Craft #4: warm-linen lounger pads (~4 cm, softly rounded) on the white lounger frames ----------
// same local frame as furnitureGeometry's 'lounger': seat box 0…0.30 over the full length, backrest block (0.55 long,
// 0.30…0.62) at the `back` end. The pad covers the seat up to the backrest, plus a slim pad on the backrest top.
export function loungerCushions(list, y0) {
  const parts = [], T = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  const pad = (frame, u0, u1, ya, yb, hw) => { const g = new RoundedBoxGeometry(Math.abs(u1 - u0), yb - ya, hw * 2, 3, 0.014); g.translate((u0 + u1) / 2, (ya + yb) / 2, 0); g.applyMatrix4(frame); parts.push(g.index ? g.toNonIndexed() : g); };
  for (const [t, x, z, L, W, a, back] of list) {
    if (t !== 'lounger') continue;
    const frame = T.compose(P.set(x, y0, z), Q.setFromEuler(E.set(0, -a, 0)), S).clone();
    const hl = L / 2, hw = W / 2 - 0.025, k = (back || 1) > 0 ? 1 : -1, bk = k * hl - k * 0.55;   // backrest inner face
    pad(frame, -k * (hl - 0.025), bk - k * 0.006, 0.3, 0.342, hw);
    pad(frame, bk + k * 0.02, k * (hl - 0.025), 0.62, 0.648, hw);
  }
  if (!parts.length) return null;
  for (const g of parts) for (const key of Object.keys(g.attributes)) if (!['position', 'normal'].includes(key)) g.deleteAttribute(key);
  return merge(parts);
}

// ---------- abstract furniture: one or two boxes per piece ----------
// Step 6 · `tallTop` (absolute y, the room's ceiling datum): every 'tall' built-in cabinet runs floor → tallTop − 0.02,
// i.e. floor-to-ceiling, its crisp white top 2 cm under the section cut; without it the legacy 2.25 m height is kept
export function furnitureGeometry(list, y0, { tallTop = null } = {}) {
  const tallH = tallTop !== null ? Math.max(2.25, tallTop - 0.02 - y0) : 2.25;
  const parts = [];
  const T = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  let frame;
  const b = (u0, ya, v0, u1, yb, v1) => { const g = box(Math.min(u0, u1), ya, Math.min(v0, v1), Math.max(u0, u1), yb, Math.max(v0, v1)); g.applyMatrix4(frame); parts.push(g); };
  const cyl = (r, ya, yb, seg = 48) => { const g = new THREE.CylinderGeometry(r, r, yb - ya, seg); g.translate(0, (ya + yb) / 2, 0); g.applyMatrix4(frame); parts.push(g.index ? g.toNonIndexed() : g); };
  for (const [t, x, z, L, W, a, back] of list) {
    frame = T.compose(P.set(x, y0, z), Q.setFromEuler(E.set(0, -a, 0)), S).clone();
    const hl = L / 2, hw = W / 2, bv = (back || 1) > 0 ? hw : -hw, s = Math.sign(bv);
    switch (t) {
      case 'sofa': case 'sectional': case 'armchair': {
        const d = Math.min(0.24, W * 0.28);
        b(-hl, 0, -hw, hl, 0.4, hw); b(-hl, 0.4, bv - s * d, hl, 0.74, bv); break;
      }
      case 'bed': {
        // Mirror-safe for both back = +1 and back = -1; non-overlapping headboard + mattress avoids coplanar z-fighting
        const headU = s * hl, hd = 0.12;
        const uSpan = (a0, b0) => { const ua = headU - s * a0, ub = headU - s * b0; return [Math.min(ua, ub), Math.max(ua, ub)]; };
        const [hu0, hu1] = uSpan(0, hd), [mu0, mu1] = uSpan(hd, 2 * hl);
        b(hu0, 0, -hw, hu1, 1.0, hw);
        b(mu0, 0, -hw, mu1, 0.46, hw);
        break;
      }
      case 'chair': case 'seat': b(-hl, 0, -hw, hl, 0.45, hw); break;
      case 'table': b(-hl, 0.7, -hw, hl, 0.76, hw); b(-hl * 0.55, 0, -hw * 0.35, hl * 0.55, 0.7, hw * 0.35); break;
      case 'roundDining': cyl(L / 2, 0.7, 0.76); cyl(L * 0.18, 0, 0.7, 24); break;
      case 'roundTable': cyl(Math.min(L, W) / 2, 0, 0.74); break;
      case 'roundCoffee': cyl(Math.min(L, W) / 2, 0, 0.38); break;
      case 'coffee': b(-hl, 0, -hw, hl, 0.36, hw); break;
      case 'console': case 'low': case 'vanity': b(-hl, 0, -hw, hl, 0.82, hw); break;
      case 'tall': b(-hl, 0, -hw, hl, tallH, hw); break;
      case 'tub': case 'sanitary': b(-hl, 0, -hw, hl, 0.45, hw); break;
      case 'rug': b(-hl, 0, -hw, hl, 0.018, hw); break;
      case 'snooker': b(-hl, 0.74, -hw, hl, 0.84, hw); b(-hl * 0.7, 0, -hw * 0.55, hl * 0.7, 0.74, hw * 0.55); break;
      // ---- 某住宅项目 B1–3F pieces (still one or two white volumes each) ----
      case 'car': b(-hl, 0.12, -hw, hl, 0.74, hw); b(-hl * 0.42, 0.74, -hw * 0.86, hl * 0.2, 1.32, hw * 0.86); break;      // stepped 2-box body, no wheels
      case 'lounger': { const k = s > 0 ? 1 : -1; b(-hl, 0, -hw, hl, 0.3, hw); b(k * hl - k * 0.55, 0.3, -hw, k * hl, 0.62, hw); break; }
      case 'night': b(-hl, 0, -hw, hl, 0.55, hw); break;
      case 'fireplace': b(-hl, 0, -hw, hl, 0.32, hw); b(-hl, 0.32, -hw, -hl + 0.42, 1.05, hw); b(hl - 0.42, 0.32, -hw, hl, 1.05, hw); b(-hl, 1.05, -hw, hl, 1.35, hw); break;
      case 'pouf': cyl(Math.min(L, W) / 2, 0, 0.42, 40); break;
      case 'tank': cyl(Math.min(L, W) / 2, 0, 1.65, 40); break;
      case 'roundRug': cyl(Math.min(L, W) / 2, 0, 0.018, 72); break;
      case 'ovalTub': { const g = new THREE.CylinderGeometry(1, 1, 0.56, 56); g.scale(hl, 1, hw); g.translate(0, 0.28, 0); g.applyMatrix4(frame); parts.push(g.toNonIndexed()); break; }
      // Step 4 · back-to-wall WC (P★03): slim cistern block against the wall, sculpted D-shaped ceramic bowl on a waisted
      // pedestal, thin seat + lid. Local +u = tank → bowl tip, L = depth (0.68), W = width (0.40).
      case 'toilet': {
        const tk = 0.17, bw = W / 2, u0 = -hl + tk + 0.005, u1 = hl;
        b(-hl, 0, -bw * 0.92, -hl + tk, 0.8, bw * 0.92);                                   // cistern block
        b(-hl - 0.002, 0.8, -bw * 0.96, -hl + tk + 0.012, 0.825, bw * 0.96);                // cistern lid
        const D = (ins, r0 = bw) => { const sh = new THREE.Shape(), r = r0 - ins, cu = u1 - ins - r;
          sh.moveTo(u0 + ins * 0.5, -r); sh.lineTo(cu, -r); sh.absarc(cu, 0, r, -Math.PI / 2, Math.PI / 2, false); sh.lineTo(u0 + ins * 0.5, r); sh.closePath(); return sh; };
        const prism = (sh, ya, yb, bev = 0) => { const g = new THREE.ExtrudeGeometry(sh, { depth: yb - ya - 2 * bev, bevelEnabled: bev > 0, bevelSize: bev, bevelThickness: bev, bevelSegments: 2, curveSegments: 28 });
          g.rotateX(Math.PI / 2); g.translate(0, yb - bev, 0); g.applyMatrix4(frame); parts.push(g.index ? g.toNonIndexed() : g); };
        prism(D(0.085), 0, 0.3);                                                             // waisted pedestal
        prism(D(0.012), 0.3, 0.4, 0.012);                                                    // bowl rim
        prism(D(0.022), 0.405, 0.43, 0.006);                                                 // seat + lid
        break;
      }
      // Step 4 · walk-in shower (P★03 shower symbol): flush stone tray, slim riser on the head wall (local −u), rain head
      case 'shower': {
        b(-hl, 0, -hw, hl, 0.022, hw);
        b(-hl + 0.02, 0, -0.014, -hl + 0.048, 2.08, 0.014);
        b(-hl + 0.02, 2.06, -0.014, -hl + 0.3, 2.08, 0.014);
        { const g = new THREE.CylinderGeometry(0.13, 0.13, 0.022, 36); g.translate(-hl + 0.36, 2.05, 0); g.applyMatrix4(frame); parts.push(g.toNonIndexed()); }
        break;
      }
      case 'arcSofa': {                                        // annular sector: x, z centre; L radius to the seat centre; W depth; a start angle; back sweep
        const r0 = L - W / 2, r1 = L + W / 2, a0 = a, a1 = a + (back || 1.5), seat = new THREE.Shape(), rest = new THREE.Shape(), rb = r1 - 0.24;
        const sector = (sh, ra, rb2) => { sh.absarc(0, 0, rb2, a0, a1, false); sh.absarc(0, 0, ra, a1, a0, true); };
        sector(seat, r0, r1); sector(rest, rb, r1);
        for (const [sh, ya, yb] of [[seat, 0, 0.4], [rest, 0.4, 0.74]]) {
          const g = new THREE.ExtrudeGeometry(sh, { depth: yb - ya, bevelEnabled: false, curveSegments: 40 });
          g.rotateX(Math.PI / 2); g.translate(x, y0 + yb, z); parts.push(g.index ? g.toNonIndexed() : g);   // shape y → world z
        }
        break;
      }
      default: b(-hl, 0, -hw, hl, L * W > 3 ? 0.3 : 0.42, hw);
    }
  }
  return merge(parts);
}

// ---------- glazing: clear pane + slender white frame ----------
export function glazing(segs, y0, y1) {
  const panes = [], frames = [];
  for (const [x0, z0, x1, z1] of segs) {
    const a = [x0, z0], c = [x1, z1], L = Math.hypot(x1 - x0, z1 - z0);
    panes.push(bar(a, c, y0 + 0.05, y1 - 0.05, 0.024));
    frames.push(bar(a, c, y0, y0 + 0.05, 0.07), bar(a, c, y1 - 0.05, y1, 0.07));
    const n = Math.max(1, Math.round(L / 2.4));
    for (let i = 0; i <= n; i++) {
      const t = i / n, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t, ux = (x1 - x0) / L * 0.02, uz = (z1 - z0) / L * 0.02;
      frames.push(bar([px - ux, pz - uz], [px + ux, pz + uz], y0, y1, 0.07));
    }
  }
  return { panes: merge(panes), frames: merge(frames) };
}

// ---------- section cut faces where walls meet the crop box ----------
function boxCuts(loops, crop, y0, y1) {
  if (!crop) return null;
  const [X0, Z0, X1, Z1] = crop, e = 0.012, parts = [];
  const on = (v, w) => Math.abs(v - w) < 0.03;
  for (const L of loops) for (let i = 0; i < L.length; i++) {
    const p = L[i], q = L[(i + 1) % L.length];
    for (const [k, v, sgn] of [[0, X0, -1], [0, X1, 1], [1, Z0, -1], [1, Z1, 1]]) {
      if (!on(p[k], v) || !on(q[k], v)) continue;
      const o = k === 0 ? [v + sgn * e, 0] : [0, v + sgn * e];
      const a = k === 0 ? [o[0], p[1]] : [p[0], o[1]], b2 = k === 0 ? [o[0], q[1]] : [q[0], o[1]];
      parts.push(bar(a, b2, y0, y1, 0.01));
    }
  }
  const g = merge(parts);
  if (g) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + p.getZ(i), p.getY(i)); }
  return g;
}

export function buildFloor(data, f, M, { cut = 4.45 } = {}) {
  const F = data.floors[f], L = data.levels[f], crop = data.crop;
  const g = new THREE.Group(); g.name = 'white-' + f;
  const y0 = L.floor, yc = y0 + cut;
  const add = (o) => { if (o) g.add(o); return o; };
  add(mesh(extrude(F.slab, L.slab0, y0), M.white, { name: 'slab' }));
  add(mesh(flat(F.inner, y0 + 0.006), M.floor, { cast: false, name: 'floor' }));
  add(mesh(extrude(F.walls, y0, yc), M.white, { name: 'walls' }));
  add(mesh(flat(F.walls, yc + 0.003), M.cut, { cast: false, name: 'cut' }));
  add(mesh(boxCuts(F.walls, crop, y0, yc), M.cut, { cast: false, name: 'cut-side' }));
  if (F.low && F.low.length) add(mesh(extrude(F.low, y0, y0 + 1.1), M.white, { name: 'low' }));
  const gz = glazing(F.glass, y0, yc);
  add(mesh(gz.panes, M.glass, { cast: false, name: 'glass' }));
  add(mesh(gz.frames, M.frame, { name: 'frames' }));
  add(mesh(furnitureGeometry(F.furniture, y0 + 0.006), M.furn, { name: 'furniture' }));
  if (F.stairs && F.stairs.length) {
    add(buildStairs(F.stairs, y0, cut, { plaster: M.stair, tread: M.tread || M.stair }));   // shadow flags are set per mesh in stairs.js
  }
  return g;
}

export function buildGround(M, y = -0.15) {
  const geo = new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2);
  const m = mesh(geo, M.ground, { cast: false, name: 'ground' });
  m.position.y = y;
  return m;
}

export function buildTrees(list, M, y = -0.15) {
  const parts = [];
  const Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3(), T = new THREE.Matrix4();
  list.forEach(([x, z, h, w], i) => {
    const g = treeGeometry(i + 3);
    g.applyMatrix4(T.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, i * 1.7, 0)), S.set(w, h, w)));
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  return mesh(merge(parts), M.tree, { name: 'trees' });
}

// =====================================================================================================
// Full model
// =====================================================================================================
export function cloneMats(P) { return Object.fromEntries(Object.entries(P).map(([k, m]) => { const c = m.clone(); c.userData = { base: m.opacity, baseT: m.transparent }; return [k, c]; })); }

export function floorMaterials(base) {
  const M = cloneMats({
    white: base.white, floor: base.floor, furn: base.furn, frame: base.frame, cut: base.cut, glass: base.glass, stair: base.stair, tread: base.tread,
    roof: base.white, flow: base.blue, fig: base.blue, water: base.water, tree: base.tree, shrub: base.shrub,
  });
  M.flow.side = THREE.DoubleSide;
  return M;
}

export function balustrade(polys, y) {
  const glass = [], cap = [];
  for (const P of polys) {
    const pts = P.filter((p, i) => !i || Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 0.05);
    // Step 6 · seamless corners: at every interior vertex the pane runs on by half its thickness and the cap by half its
    // width, so neighbouring runs overlap (no notch, no slit) while the free ends stop exactly on their wall faces
    const ext = (a, b, ea, eb) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; return [[a[0] - ux * ea, a[1] - uz * ea], [b[0] + ux * eb, b[1] + uz * eb]]; };
    for (let i = 1; i < pts.length; i++) {
      const first = i === 1, last = i === pts.length - 1;
      glass.push(bar(...ext(pts[i - 1], pts[i], first ? 0 : 0.01, last ? 0 : 0.01), y + 0.05, y + 1.05, 0.02));
      cap.push(bar(...ext(pts[i - 1], pts[i], first ? 0 : 0.03, last ? 0 : 0.03), y + 1.05, y + 1.1, 0.06));
    }
  }
  return { glass: merge(glass), cap: merge(cap) };
}

// ---------- planting: white branching trees + soft white mounds ----------
const SPECIES = {
  canopy: { opt: { depth: 4, kids: [3, 3, 2, 2] }, h: [4.2, 7.4], k: 1.2, base: 1.6, w: 0.72 },
  columnar: { opt: { depth: 4, kids: [4, 2, 2, 2] }, h: [5.2, 8.8], k: 1.3, base: 2.0, w: 0.34 },
  maple: { opt: { depth: 4, kids: [3, 3, 2, 2] }, h: [2.8, 4.6], k: 1.1, base: 1.3, w: 0.86 },
  pine: { opt: { depth: 3, kids: [5, 2, 2] }, h: [3.6, 6.0], k: 1.0, base: 1.8, w: 0.78 },
};
const treeCache = {};
const treeGeo = (kind, v) => { const key = kind + v; if (!treeCache[key]) { const g = treeGeometry(v * 13 + kind.length * 5 + 1, SPECIES[kind].opt); treeCache[key] = g.index ? g.toNonIndexed() : g; } return treeCache[key]; };
let moundGeo = null;
export function buildPlanting(list, M, { hedges = [], hedgeY = 0 } = {}) {
  // list: [x, z, y, kind, size]
  const trees = [], mounds = [];
  const Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3(), T = new THREE.Matrix4();
  let s = 17; const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  if (!moundGeo) { moundGeo = new THREE.IcosahedronGeometry(1, 1); moundGeo.deleteAttribute('uv'); if (moundGeo.index) moundGeo = moundGeo.toNonIndexed(); moundGeo.computeVertexNormals(); }
  for (const [x, z, y, kind, size] of list) {
    const sp = SPECIES[kind];
    if (sp) {
      const h = Math.min(sp.h[1], Math.max(sp.h[0], size * sp.k + sp.base)) * (0.9 + r() * 0.2), w = h * sp.w * (0.9 + r() * 0.2);
      const g = treeGeo(kind, Math.floor(r() * 4)).clone();
      g.applyMatrix4(T.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, r() * 6.28, 0)), S.set(w, h, w)));
      trees.push(g);
    } else if (kind === 'shrub') {
      const n = 1 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const a = r() * 6.28, d = i ? size * 0.45 : 0, rs = size * (i ? 0.55 : 0.7) * (0.85 + r() * 0.3);
        const g = moundGeo.clone(); g.applyMatrix4(T.compose(P.set(x + Math.cos(a) * d, y + rs * 0.42, z + Math.sin(a) * d), Q.identity(), S.set(rs, rs * 0.72, rs)));
        mounds.push(g);
      }
    }
  }
  const hedgeBoxes = hedges.map(([x0, z0, x1, z1]) => box(x0 + 0.1, hedgeY, z0 + 0.1, x1 - 0.1, hedgeY + 0.9, z1 - 0.1));
  const g = new THREE.Group(); g.name = 'planting';
  const t = mesh(merge(trees), M.tree, { name: 'trees' }); if (t) g.add(t);
  const m = mesh(merge([...mounds, ...hedgeBoxes]), M.shrub, { name: 'shrubs' }); if (m) g.add(m);
  return g;
}

// ---------- one floor of the full model ----------
// returns { group, roof, fadeMats } ; group holds everything that fades with the floor
export function buildFullFloor(data, f, M, { nextFloor, plants = [] } = {}) {
  const F = data.floors[f], L = data.levels[f];
  const g = new THREE.Group(); g.name = 'floor-' + f;
  const y0 = L.floor, yc = L.ceil;
  const add = (o) => { if (o) g.add(o); return o; };
  add(mesh(extrude(F.slab, L.slab0, y0), M.white, { name: 'slab' }));
  add(mesh(flat(F.inner, y0 + 0.006), M.floor, { cast: false, name: 'floor' }));
  add(mesh(extrude(F.walls, y0, yc), M.white, { name: 'walls' }));
  const cap = add(mesh(flat(F.walls, yc + 0.004), M.cut, { cast: false, name: 'cut' }));
  if (F.low && F.low.length) add(mesh(extrude(F.low, y0, y0 + 1.1), M.white, { name: 'low' }));
  const gz = glazing(F.glass, y0, yc);
  add(mesh(gz.panes, M.glass, { cast: false, name: 'glass' }));
  add(mesh(gz.frames, M.frame, { name: 'frames' }));
  if (F.rail && F.rail.length) { const b = balustrade(F.rail, y0); add(mesh(b.glass, M.glass, { cast: false, name: 'glass' })); add(mesh(b.cap, M.frame, { name: 'rail' })); }
  if (F.planters && F.planters.length) add(mesh(merge(F.planters.map(([x0, z0, x1, z1]) => box(x0, y0, z0, x1, y0 + 0.55, z1))), M.white, { name: 'planters' }));
  for (const [x0, z0, x1, z1] of F.pools || []) add(mesh(box(x0, y0 + 0.01, z0, x1, y0 + 0.05, z1), M.water, { cast: false, name: 'water' }));
  add(mesh(furnitureGeometry(F.furniture, y0 + 0.006), M.furn, { name: 'furniture' }));
  if (F.stairs && F.stairs.length && nextFloor !== undefined) {
    add(buildStairs(F.stairs, y0, nextFloor - y0, { plaster: M.stair, tread: M.tread || M.stair }));   // shadow flags are set per mesh in stairs.js
  }
  if (plants.length) add(buildPlanting(plants, M));
  // diagram layer (Klein blue): circulation + scale figures
  if (F.flows && F.flows.length) add(flowLines(F.flows, y0 + 0.022, M.flow, { width: 0.075, dash: 0.34, gap: 0.26, head: 0.5 }));
  if (F.figures && F.figures.length) add(figures(F.figures.map(([x, z, h]) => [x, z, h]), y0 + 0.006, M.fig));
  // roof: its own group so it can be lifted away in cut views
  const roof = new THREE.Group(); roof.name = 'roof-' + f;
  if (F.roof && F.roof.length) { const top = f === '3F' ? yc + 0.55 : yc + 0.5; const m = mesh(extrude(F.roof, yc, top), M.roof, { name: 'roof' }); if (m) roof.add(m); }
  return { group: g, roof, cap };
}

// ---------- site: endless ground (closed / excavated), paving, water, sunken lounge, planting ----------
export const GROUND = -0.15;
export const PIT = [-47, -17, 84, 32];
const PIT_FLOOR = -10.62, SKIN0 = -0.45, EXT = 1600;
export function siteMaterials(base) {
  const M = cloneMats({ ground: base.ground, groundPit: base.ground, earth: base.earth, pave: base.pave, water: base.water, basin: base.white, tree: base.tree, shrub: base.shrub });
  return M;
}
const planarUV = (g, k) => { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / k, p.getZ(i) / k); return g; };
export function buildSite(data, M) {
  const S = data.site;
  const closed = new THREE.Group(), pit = new THREE.Group(), common = new THREE.Group(), veg = new THREE.Group();
  closed.name = 'ground-closed'; pit.name = 'ground-pit'; common.name = 'site-common'; veg.name = 'site-veg';
  const big = [[-EXT, -EXT], [EXT, -EXT], [EXT, EXT], [-EXT, EXT]];
  const lawn = planarUV(extrude([shapeWithHoles(big, [S.court, S.pool, S.booth, S.pond])], SKIN0, GROUND), 1);
  closed.add(mesh(lawn, M.ground, { cast: false, name: 'ground' }));
  {
    const [a, b, c, d] = PIT, hole = [[a, b], [c, b], [c, d], [a, d]], t = 0.3;
    pit.add(mesh(planarUV(extrude([shapeWithHoles(big, [hole])], SKIN0, GROUND - 0.004), 1), M.groundPit, { cast: false, name: 'ground' }));
    pit.add(mesh(merge([box(a - t, PIT_FLOOR, b - t, c + t, GROUND - 0.004, b), box(a - t, PIT_FLOOR, d, c + t, GROUND - 0.004, d + t), box(a - t, PIT_FLOOR, b, a, GROUND - 0.004, d), box(c, PIT_FLOOR, b, c + t, GROUND - 0.004, d)]), M.earth, { name: 'earth' }));
    pit.add(mesh(box(a, PIT_FLOOR - 0.1, b, c, PIT_FLOOR, d), M.earth, { cast: false, name: 'pit-floor' }));
  }
  common.add(mesh(extrude(S.paving, GROUND, GROUND + 0.05), M.pave, { name: 'paving' }));
  common.add(mesh(merge([flat([S.pool], GROUND - 0.2), flat([S.pond], GROUND - 0.22)]), M.water, { cast: false, name: 'water' }));
  const rim = (loop, y) => merge(loop.map((p, i) => bar(p, loop[(i + 1) % loop.length], y, GROUND, 0.04)));
  common.add(mesh(merge([rim(S.pool, GROUND - 0.32), rim(S.pond, GROUND - 0.32)]), M.basin, { cast: false, name: 'rims' }));
  {
    const [[a, b], , [c, d]] = S.booth, y = GROUND - 0.9;
    common.add(mesh(merge([box(a, y, b, c, y + 0.05, d), rim(S.booth, y),
      box(a + 0.3, y, b + 0.3, a + 0.95, y + 0.45, d - 0.3), box(c - 0.95, y, b + 0.3, c - 0.3, y + 0.45, d - 0.3), box(a + 0.95, y, b + 0.3, c - 0.95, y + 0.45, b + 0.95),
      new THREE.CylinderGeometry(0.55, 0.55, 0.36, 40).translate((a + c) / 2, y + 0.18, (b + d) / 2 + 0.4)]), M.basin, { name: 'lounge' }));
  }
  const onGround = S.plants.filter(p => Math.abs(p[2]) < 0.01 && !['grass', 'bamboo'].includes(p[3])).map(p => [p[0], p[1], GROUND, p[3], p[4]]);
  veg.add(buildPlanting(onGround, M, { hedges: S.hedges, hedgeY: GROUND }));
  // planting rooted on floors (sunken garden, terraces) → handed back per floor
  const byFloor = {};
  for (const p of S.plants) if (Math.abs(p[2]) >= 0.01 && !['grass', 'bamboo'].includes(p[3])) {
    const f = Object.keys(data.levels).reduce((best, k) => Math.abs(data.levels[k].floor - p[2]) < Math.abs(data.levels[best].floor - p[2]) ? k : best, '1F');
    (byFloor[f] = byFloor[f] || []).push(p);
  }
  return { closed, pit, common, veg, byFloor };
}
