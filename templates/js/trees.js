// Procedural "model-maker" trees: slender pale branching armatures, like the wire-and-plaster trees on a presentation model
// (Step 4: the armature carries muted sage / moss / olive foliage clouds at its tips — js/w/foliage.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
const Y = new THREE.Vector3(0, 1, 0);

// Normalised tree: height ≈ 1, crown radius ≈ 0.42. g.userData.tips = branch-tip points [x, y, z, level] (normalised too),
// where the Step-4 foliage clouds are clustered (js/w/foliage.js)
export function treeGeometry(seed = 1, { depth = 5, kids = [3, 3, 2, 2, 2] } = {}) {
  const r = rng(seed * 7919 + 13), parts = [], tips = [];
  const q = new THREE.Quaternion(), m = new THREE.Matrix4(), s = new THREE.Vector3(1, 1, 1);
  function seg(p, dir, len, r0, r1) {
    const g = new THREE.CylinderGeometry(r1, r0, len, 5, 1, true);
    q.setFromUnitVectors(Y, dir);
    m.compose(p.clone().addScaledVector(dir, len / 2), q, s);
    g.applyMatrix4(m);
    parts.push(g);
  }
  function grow(p, dir, len, rad, level) {
    const r1 = rad * 0.66;
    seg(p, dir, len, rad, r1);
    const end = p.clone().addScaledVector(dir, len);
    if (level >= depth - 1) tips.push([end.x, end.y, end.z, level]);
    if (level >= depth) return;
    const n = kids[level] + (r() < 0.35 ? 1 : 0), phase = r() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      // Spread around the parent, biased upward so the crown stays vase-shaped
      const az = phase + (i / n) * Math.PI * 2 + (r() - 0.5) * 0.9;
      const tilt = (level === 0 ? 0.42 : 0.5) + r() * 0.32;
      const side = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : Y).normalize();
      side.applyAxisAngle(dir, az);
      const nd = dir.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(side, Math.sin(tilt));
      nd.y += 0.18 + 0.1 * (depth - level) / depth; nd.normalize();
      const start = level === 0 ? p.clone().addScaledVector(dir, len * (0.72 + r() * 0.28)) : end;
      grow(start, nd, len * (0.66 + r() * 0.16), r1 * (0.9 + r() * 0.15), level + 1);
    }
  }
  grow(new THREE.Vector3(0, 0, 0), new THREE.Vector3((r() - .5) * .06, 1, (r() - .5) * .06).normalize(), 0.36, 0.022, 0);
  const g = mergeGeometries(parts.map(p => p.toNonIndexed()));
  parts.forEach(p => p.dispose());
  // normalise to height 1
  g.computeBoundingBox();
  const h = g.boundingBox.max.y;
  g.scale(1 / h, 1 / h, 1 / h);
  g.computeVertexNormals();
  g.userData.tips = tips.map(([x, y, z, l]) => [x / h, y / h, z / h, l]);
  return g;
}

// Instanced forest: list of [x, z, canopyRadius, baseY]
export function forest(list, material, variants = 5) {
  const geos = Array.from({ length: variants }, (_, i) => treeGeometry(i + 1));
  const buckets = geos.map(() => []);
  const r = rng(99);
  for (const [x, z, cr, y0 = 0] of list) {
    const h = Math.min(10.5, Math.max(3.2, cr * 1.55 + 1.4)) * (0.9 + r() * 0.2);
    const w = Math.max(cr * 1.9, h * 0.62) * (0.92 + r() * 0.16);
    buckets[Math.floor(r() * variants)].push({ x, z, y0, h, w, rot: r() * Math.PI * 2 });
  }
  const group = new THREE.Group();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  geos.forEach((g, i) => {
    const B = buckets[i]; if (!B.length) return;
    const im = new THREE.InstancedMesh(g, material, B.length);
    B.forEach((t, k) => { q.setFromEuler(e.set(0, t.rot, 0)); m.compose(new THREE.Vector3(t.x, t.y0, t.z), q, new THREE.Vector3(t.w, t.h, t.w)); im.setMatrixAt(k, m); });
    im.castShadow = true; im.receiveShadow = true;
    im.userData.trees = B;
    group.add(im);
  });
  return group;
}

// ---------------------------------------------------------------------------------------------------------------------
// Step 5 · Style D sculpted Oriental courtyard tree (contemporary Aman-garden multi-stem: Japanese maple / hackberry /
// courtyard pine). Built straight in world space so every stem point and limb tip can be clamped against the
// architecture (js/w/clearance.js) while it grows. 2–3 slender, gently curved stems diverge from one root, each
// throwing near-horizontal limbs at staggered tiers; every limb tip is a foliage-pad anchor (userData.pads) — the pads
// (js/w/foliage.js) read as horizontally layered clouds with breathing gaps between the tiers.
//   opts: { x, y, z, H (height), W (crown width), stems, rnd, clear (Clearance near the tree) }
//   returns { geo, pads: [{ x, y, z, R, T, tier }] }
// ---------------------------------------------------------------------------------------------------------------------
const bez = (a, b, c, d, t) => { const u = 1 - t; return a.clone().multiplyScalar(u * u * u).addScaledVector(b, 3 * u * u * t).addScaledVector(c, 3 * u * t * t).addScaledVector(d, t * t * t); };
function tube(parts, pts, r0, r1, radial = 7) {           // tapered chain of short cylinders + ball joints (no cracks at bends)
  const q = new THREE.Quaternion(), m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), d = new THREE.Vector3();
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = a.distanceTo(b); if (L < 1e-4) continue;
    const ra = r0 + (r1 - r0) * (i / (pts.length - 1)), rb = r0 + (r1 - r0) * ((i + 1) / (pts.length - 1));
    const g = new THREE.CylinderGeometry(rb, ra, L, radial, 1, true);
    d.subVectors(b, a).normalize(); q.setFromUnitVectors(Y, d); m.compose(a.clone().lerp(b, 0.5), q, one); g.applyMatrix4(m);
    parts.push(g.toNonIndexed());
    if (i > 0) { const s = new THREE.SphereGeometry(ra * 1.02, radial, 4); s.translate(a.x, a.y, a.z); parts.push(s.toNonIndexed()); }
  }
}
export function orientalTree({ x, y, z, H, W, stems = 3, rnd, clear }) {
  const r = rnd, parts = [], pads = [], base = new THREE.Vector3(x, y, z), up = new THREE.Vector3(0, 1, 0);
  const cl = (p, margin, hy = 0) => { if (!clear) return p; const [px, pz] = clear.clamp(x, z, p.x, p.y, p.z, margin, hy); p.x = px; p.z = pz; return p; };
  // lean the stems into the open: sample the free distance around the trunk at crown height
  const dirs = Array.from({ length: 16 }, (_, i) => { const a = i / 16 * Math.PI * 2; return { a, f: clear ? clear.free(x, z, Math.cos(a), Math.sin(a), y + H * 0.65, H * 0.3) : 9 }; });
  const best = dirs.slice().sort((p, q) => q.f - p.f)[0].a, phase = best + (r() - 0.5) * 0.6;
  const rb = 0.03 + H * 0.011, tierBase = [0.46, 0.62, 0.78, 0.92];
  for (let s = 0; s < stems; s++) {
    let az = phase + (s ? (s % 2 ? 1 : -1) * (1.6 + r() * 0.7) * (stems === 2 ? 1.2 : 1) : (r() - 0.5) * 0.5);
    const free = clear ? clear.free(x, z, Math.cos(az), Math.sin(az), y + H * 0.6, H * 0.3) : 9;
    const main = s === 0, h = H * (main ? 0.95 + r() * 0.05 : 0.74 + r() * 0.12);
    const lean = Math.min(main ? 0.12 + r() * 0.1 : 0.22 + r() * 0.14, Math.max(0.02, (free - W * 0.18) / h));
    const dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az)), perp = new THREE.Vector3(-dir.z, 0, dir.x), sway = (r() - 0.5) * h * 0.12;
    const P0 = base.clone().addScaledVector(dir, 0.03 + (main ? 0 : 0.03));
    const P1 = P0.clone().addScaledVector(up, h * 0.33).addScaledVector(dir, h * lean * 0.18);
    const P2 = P0.clone().addScaledVector(up, h * 0.68).addScaledVector(dir, h * lean * 0.62).addScaledVector(perp, sway);
    const P3 = P0.clone().addScaledVector(up, h).addScaledVector(dir, h * lean * 0.95).addScaledVector(perp, sway * 0.4);
    const N = 12, pts = Array.from({ length: N + 1 }, (_, i) => cl(bez(P0, P1, P2, P3, i / N), 0.12));
    tube(parts, pts, rb * (main ? 1 : 0.78), 0.016, 7);
    // tiers: staggered per stem so the whole crown shows 3–5 distinct floating layers
    const tiers = tierBase.filter((t, i) => main ? i >= 0 : i >= 1).map(t => Math.min(0.97, t + (s * 0.055) + (r() - 0.5) * 0.04));
    if (!main && r() < 0.4) tiers.shift();
    for (const [ti, t] of tiers.entries()) {
      const Q = bez(P0, P1, P2, P3, t), hh = Q.y - y;
      const nl = t < 0.6 && r() < 0.45 ? 2 : 1;                 // thinned: mostly one limb per tier → clear gaps
      for (let k = 0; k < nl; k++) {
        const la = az + (nl === 1 ? (r() - 0.5) * 1.4 : (k ? 1 : -1) * (0.9 + r() * 0.9)) + (ti % 2 ? 0.5 : -0.5);
        const ld = new THREE.Vector3(Math.cos(la), 0, Math.sin(la));
        const Lb = W * 0.5 * (0.42 + r() * 0.3) * (1.12 - 0.42 * t);
        const R = W * (0.14 + r() * 0.035) * (1.12 - 0.3 * t), T = R * (0.3 + r() * 0.06);
        let E = Q.clone().addScaledVector(ld, Lb).addScaledVector(up, 0.08 + r() * 0.16);
        E = cl(E, R + 0.2, T);                                  // pad + leaf-card overhang stay clear of the architecture
        const M = Q.clone().lerp(E, 0.5).addScaledVector(up, -0.06 - r() * 0.05);
        const lp = [Q, Q.clone().lerp(M, 0.5), M, M.clone().lerp(E, 0.5).addScaledVector(up, 0.02), E].map(p => p.clone());
        tube(parts, lp, rb * 0.42 * (1.1 - t * 0.5), 0.011, 6);
        pads.push({ x: E.x, y: E.y + T * 0.15, z: E.z, R, T, tier: ti + s, h01: hh / H });
        // fork: a second, smaller cloud beside the first so the layer reads as a wide lush plate (denser crown)
        if (r() < 0.3) {
          const fa = la + (r() < 0.5 ? 1 : -1) * (0.7 + r() * 0.5), R2 = R * (0.62 + r() * 0.18);
          let F2 = E.clone().addScaledVector(new THREE.Vector3(Math.cos(fa), 0, Math.sin(fa)), R * 0.95).addScaledVector(up, (r() - 0.4) * 0.12);
          F2 = cl(F2, R2 + 0.2, R2 * 0.4);
          tube(parts, [E.clone().addScaledVector(up, -0.05), E.clone().lerp(F2, 0.5).addScaledVector(up, -R2 * 0.22), F2.clone().addScaledVector(up, -R2 * 0.12)], 0.011, 0.007, 5);   // tucked under the clouds
          pads.push({ x: F2.x, y: F2.y + R2 * 0.06, z: F2.z, R: R2, T: R2 * 0.4, tier: ti + s, h01: (F2.y - y) / H });
        }
      }
    }
    // crown cloud at the stem top
    const Rt = W * (0.15 + r() * 0.04) * (main ? 1.05 : 0.9), top = cl(P3.clone().addScaledVector(up, 0.05), Rt + 0.2, Rt * 0.4);
    pads.push({ x: top.x, y: top.y, z: top.z, R: Rt, T: Rt * 0.42, tier: 9, h01: 1 });
  }
  // root flare
  const flare = new THREE.CylinderGeometry(rb * 1.05, rb * 1.9, 0.18, 9, 1, true); flare.translate(x, y + 0.09, z); parts.push(flare.toNonIndexed());
  for (const p of parts) { for (const k of Object.keys(p.attributes)) if (k !== 'position' && k !== 'normal') p.deleteAttribute(k); }
  const geo = mergeGeometries(parts, false); parts.forEach(p => p.dispose());
  return { geo, pads };
}
