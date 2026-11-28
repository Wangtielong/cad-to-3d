// Klein-blue diagram layer: dashed circulation ribbons (no arrowheads: routes read as connections, not directions), scale figures.
import * as THREE from 'three';
import { merge } from '../geo.js';

function quad(a, b, w, y) {          // flat ribbon from a to b
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), nx = -dz / L * w / 2, nz = dx / L * w / 2;
  const p = [a[0] + nx, y, a[1] + nz, a[0] - nx, y, a[1] - nz, b[0] + nx, y, b[1] + nz, b[0] - nx, y, b[1] - nz];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...p.slice(0, 3), ...p.slice(6, 9), ...p.slice(3, 6), ...p.slice(3, 6), ...p.slice(6, 9), ...p.slice(9, 12)], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(18).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(Array(12).fill(0), 2));
  return g;
}
// paths: [{ pts: [[x,z]...] }] — dashes run continuously around corners
export function flowLines(paths, y, mat, { width = 0.11, dash = 0.42, gap = 0.3 } = {}) {
  const parts = [];
  for (const P of paths) {
    const pts = P.pts, cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const end = cum[cum.length - 1];
    const pointAt = d => { let i = 1; while (i < cum.length - 1 && cum[i] < d) i++; const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; };
    for (let d0 = 0; d0 < end; d0 += dash + gap) {
      const d1 = Math.min(end, d0 + dash);
      // split the dash at polyline vertices
      const cuts = [d0, ...cum.filter(c => c > d0 && c < d1), d1];
      for (let k = 1; k < cuts.length; k++) if (cuts[k] - cuts[k - 1] > 0.01) parts.push(quad(pointAt(cuts[k - 1]), pointAt(cuts[k]), width, y));
    }
  }
  const m = new THREE.Mesh(merge(parts), mat); m.name = 'flows'; m.receiveShadow = true;
  return m;
}

// Scale figures: abstract capsule bodies + heads
export function figures(list, y0, mat) {
  const parts = [];
  for (const [x, z, h = 1.72, lean = 0] of list) {
    const body = new THREE.CapsuleGeometry(0.17, h * 0.56, 4, 10); body.scale(1, 1, 0.72);
    body.rotateZ(lean); body.translate(x, y0 + 0.17 + h * 0.28 + 0.02, z);
    const head = new THREE.SphereGeometry(0.11, 14, 10); head.translate(x + Math.sin(-lean) * h * 0.3, y0 + h - 0.11, z);
    parts.push(body.toNonIndexed(), head.toNonIndexed());
  }
  const m = new THREE.Mesh(merge(parts), mat); m.name = 'figures'; m.castShadow = true; m.receiveShadow = true;
  return m;
}
