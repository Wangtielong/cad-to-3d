// 某住宅项目 · Step 5 Style D greenery (user pick "D, 树冠再茂密一点"): contemporary Oriental layered canopies + zen moss.
//   pads    : every limb tip of the sculpted multi-stem armature (js/trees.js → orientalTree) carries a horizontally
//             flattened foliage cloud — a dense shell of alpha-tested botanical leaf-cluster cards (procedural
//             CanvasTexture of fine pointed leaves, alphaTest 0.45) around a soft, darker core, vertex-coloured from deep
//             moss #4a604a underneath through pine-sage #687f64 to sunlit #80967b on top. Normals are pad-spherical so a
//             cloud shades as one soft mass; cards carry a matching customDepthMaterial → real dappled leaf shadows.
//   cushions: ultra-smooth (SphereGeometry 22×16, smooth normals) gently undulating squashed moss pillows in
//             #566b52 / #677d62 / #778c71 with a fine flocked grain map — hand-flocked architectural moss, zero facets.
//   tufts   : delicate low crossed leaf cards sprinkled through planter beds.
// Everything is merged per planting group (3 meshes: cards / cores + cushions / tufts share the card material).
// Every card, core vertex and cushion is clamped against the architecture (js/w/clearance.js) before merging.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const C = h => new THREE.Color(h);
const LEAF_LO = C('#4a604a'), LEAF_MID = C('#687f64'), LEAF_HI = C('#80967b');
const MOSS = [C('#566b52'), C('#677d62'), C('#778c71')];
export const LEAF_HEX = ['#80967b', '#687f64', '#4a604a'];
const rngOf = seed => { let s = (seed * 16807 + 11) % 2147483647 || 7; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; };
const leafCol = (k, out) => (k < 0.5 ? out.copy(LEAF_LO).lerp(LEAF_MID, k * 2) : out.copy(LEAF_MID).lerp(LEAF_HI, (k - 0.5) * 2));

// ---------- textures ----------
let LEAF_TEX = null, GRAIN_TEX = null;
export function leafTexture() {                                // a round, feathery cluster of ~110 fine pointed leaves
  if (LEAF_TEX) return LEAF_TEX;
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), r = rngOf(41);
  g.clearRect(0, 0, n, n);
  const leaf = (x, y, a, L, w, v) => {
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(L * 0.25, -w, L * 0.7, -w * 0.9, L, 0);
    g.bezierCurveTo(L * 0.7, w * 0.9, L * 0.25, w, 0, 0); g.fill();
    g.strokeStyle = `rgba(0,0,0,0.16)`; g.lineWidth = 0.8; g.beginPath(); g.moveTo(L * 0.08, 0); g.lineTo(L * 0.85, 0); g.stroke();   // midrib
    g.restore();
  };
  // back (darker) leaves first, then the brighter crown leaves on top — gives each card its own internal depth
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 64; i++) {
    const rr = Math.pow(r(), pass ? 0.75 : 0.55) * n * (pass ? 0.36 : 0.4), a = r() * Math.PI * 2;
    const x = n / 2 + Math.cos(a) * rr, y = n / 2 + Math.sin(a) * rr * 0.92;
    const out = a + (r() - 0.5) * 1.3, L = 20 + r() * 18, w = 5 + r() * 4;
    leaf(x - Math.cos(out) * L * 0.3, y - Math.sin(out) * L * 0.3, out, L, w, Math.round(pass ? 222 + r() * 33 : 178 + r() * 40));
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (LEAF_TEX = t);
}
export function grainTexture() {                               // fine flocked moss grain (tileable)
  if (GRAIN_TEX) return GRAIN_TEX;
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), r = rngOf(77), img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) { const v = 222 + Math.round((r() + r() + r() - 1.5) * 34); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  for (let k = 0; k < 900; k++) { const v = 196 + r() * 40; g.fillStyle = `rgba(${v},${v + 4},${v},0.5)`; g.beginPath(); g.arc(r() * n, r() * n, 0.6 + r() * 1.4, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 3); t.anisotropy = 4;
  return (GRAIN_TEX = t);
}

// ---------- materials ----------
export function leafMaterial() {                               // leaf-cluster cards (cut-out), front faces only (cards are built two-sided)
  return new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, map: leafTexture(), alphaTest: 0.45, roughness: 0.88, metalness: 0, side: THREE.FrontSide });
}
export function mossMaterial() {                               // pad cores + cushions: velvety matte, smooth shading
  return new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, map: grainTexture(), roughness: 0.97, metalness: 0, flatShading: false });
}
let DEPTH = null;
export function leafDepthMaterial() {                          // dappled shadows: the sun's depth pass honours the leaf cut-outs
  if (!DEPTH) DEPTH = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTexture(), alphaTest: 0.45 });
  return DEPTH;
}

// ---------- builder ----------
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _col = new THREE.Color();
let SPH = null;
const sphere = () => SPH || (SPH = new THREE.SphereGeometry(1, 22, 16));
export class Foliage {
  constructor(seed = 1) { this.r = rngOf(seed); this.card = { p: [], n: [], c: [], uv: [] }; this.solid = []; this.stats = { cards: 0, pads: 0, cushions: 0, tufts: 0, clamped: 0 }; }
  // one two-sided leaf card: centre p, plane normal pn, half-size s, shading normal sn, colour col; `clamp(p, margin)` → p
  cardAt(p, pn, s, sn, col, spin) {
    const D = this.card;
    _a.set(1, 0, 0); if (Math.abs(pn.x) > 0.9) _a.set(0, 0, 1);
    _a.cross(pn).normalize(); _b.crossVectors(pn, _a).normalize();
    const cs = Math.cos(spin), sn0 = Math.sin(spin), ux = _a.clone().multiplyScalar(cs).addScaledVector(_b, sn0), uy = _b.clone().multiplyScalar(cs).addScaledVector(_a, -sn0);
    const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => p.clone().addScaledVector(ux, i * s).addScaledVector(uy, j * s));
    const UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const idx of [[0, 1, 2, 0, 2, 3], [0, 2, 1, 0, 3, 2]]) for (const k of idx) {
      D.p.push(P[k].x, P[k].y, P[k].z); D.n.push(sn.x, sn.y, sn.z); D.c.push(col.r, col.g, col.b); D.uv.push(UV[k][0], UV[k][1]);
    }
    this.stats.cards++;
  }
  // horizontally flattened lush cloud pad (radius R, thickness T) — dense card shell over a soft darker core
  pad({ x, y, z, R, T, h01 = 0.6 }, clamp, density = 1.35) {
    const r = this.r, c = new THREE.Vector3(x, y, z), tint = 0.99 + r() * 0.1;
    this.stats.pads++;
    // core: squashed smooth ellipsoid, slightly sunk, vertices clamped
    const g = sphere().clone(), P = g.attributes.position, col = new Float32Array(P.count * 3), ph = r() * 6.28;
    for (let i = 0; i < P.count; i++) {
      const sx = P.getX(i), sy = P.getY(i), sz = P.getZ(i), wob = 1 + 0.06 * Math.sin(3 * Math.atan2(sz, sx) + ph) * (1 - sy * sy);
      _v.set(x + sx * R * 0.6 * wob, y + (sy < 0 ? sy * 0.62 : sy) * T * 0.42 - T * 0.08, z + sz * R * 0.6 * wob);
      if (clamp) clamp(_v, 0.02);
      P.setXYZ(i, _v.x, _v.y, _v.z);
      leafCol(Math.max(0, Math.min(1, 0.15 + (sy + 1) * 0.3 + h01 * 0.12)), _col).multiplyScalar(0.92 * tint);
      col[i * 3] = _col.r; col[i * 3 + 1] = _col.g; col[i * 3 + 2] = _col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    this.solid.push(g);
    // leaf shell: area-proportional count, biased to the dome surface so the silhouette is crisp and lush
    const n = Math.round(58 * density * Math.pow(R / 0.6, 2) + 10);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, q = Math.sqrt(0.08 + r() * 0.92), under = r() < 0.2;
      const dome = Math.sqrt(Math.max(0, 1 - q * q));
      const yy = under ? -T * (0.12 + 0.3 * dome * r()) : T * (0.02 + 0.5 * dome * (0.55 + r() * 0.5));
      const p = new THREE.Vector3(x + Math.cos(a) * q * R, y + yy, z + Math.sin(a) * q * R);
      const s = R * (0.2 + r() * 0.09) + 0.05;                               // card half-size ≈ 0.12–0.24 m
      if (clamp && !clamp(p, s * 0.9)) continue;
      // plane normal: up, tilting outward toward the rim; shading normal: pad-spherical (cloud reads as one mass)
      const tilt = q * (0.55 + r() * 0.5) + (r() - 0.5) * 0.3;
      const pn = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt) * (under ? -1 : 1), Math.sin(a) * Math.sin(tilt)).normalize();
      const sn = _n.set((p.x - x) / R, (p.y - y) / (T * 0.7) + 0.35, (p.z - z) / R).normalize().clone();
      const k = under ? 0.08 + r() * 0.22 : 0.45 + (yy / T) * 1.0 + (r() - 0.5) * 0.24 + h01 * 0.08;
      leafCol(Math.max(0, Math.min(1, k)), _col).multiplyScalar(tint * (0.95 + r() * 0.1));
      this.cardAt(p, pn, s, sn, _col.clone(), r() * 6.28);
    }
  }
  // smooth zen moss cushion: squashed sphere with gentle low-frequency undulation, sunk a touch into the ground
  cushion(x, y, z, rx, ry, rz, tone = 1, clamp) {
    const r = this.r, g = sphere().clone(), P = g.attributes.position, col = new Float32Array(P.count * 3);
    const base = MOSS[Math.max(0, Math.min(2, tone))], f1 = r() * 6.28, f2 = r() * 6.28, rot = r() * 6.28, cr = Math.cos(rot), sr = Math.sin(rot);
    for (let i = 0; i < P.count; i++) {
      let sx = P.getX(i), sy = P.getY(i), sz = P.getZ(i);
      const th = Math.atan2(sz, sx), w = 1 + 0.07 * Math.sin(2 * th + f1) * (1 - sy * sy) + 0.04 * Math.sin(3 * th + f2) * Math.max(0, sy);
      if (sy < -0.35) sy = -0.35 + (sy + 0.35) * 0.3;                          // flat-ish underside
      const lx = sx * rx * w, lz = sz * rz * w;
      _v.set(x + lx * cr - lz * sr, y + sy * ry - ry * 0.08, z + lx * sr + lz * cr);
      if (clamp) clamp(_v, 0.01);
      P.setXYZ(i, _v.x, _v.y, _v.z);
      _col.copy(base).multiplyScalar(0.84 + 0.2 * (sy + 1) * 0.5 + (r() - 0.5) * 0.03);
      col[i * 3] = _col.r; col[i * 3 + 1] = _col.g; col[i * 3 + 2] = _col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    this.solid.push(g); this.stats.cushions++;
  }
  // a pruned cushion cluster (shrub symbol): one main pillow + 1–3 satellites, layered heights
  shrub(x, y, z, size, clamp, push) {
    const r = this.r, R = Math.max(0.28, Math.min(0.85, size));
    const n = 1 + Math.floor(r() * 3);
    for (let i = 0; i <= n; i++) {
      const a = r() * 6.28, d = i ? R * (0.7 + r() * 0.35) : 0, rs = i ? R * (0.45 + r() * 0.2) : R;
      let cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d;
      if (push) { const q = push(cx, cz, y + rs * 0.4, rs); if (q) { cx = q[0]; cz = q[1]; } }
      this.cushion(cx, y + rs * 0.42, cz, rs, rs * (0.5 + r() * 0.12), rs * (0.85 + r() * 0.2), i ? (r() < 0.5 ? 0 : 2) : 1, clamp);
    }
  }
  // low moss pillows at a tree foot (as in the Style D reference: soft mounds gathered round the stems)
  skirt(x, y, z, R, k, clamp, push) {
    const r = this.r;
    for (let i = 0; i < k; i++) {
      const a = (i / k) * 6.28 + r() * 0.7, d = R * (0.35 + r() * 0.45), rs = 0.26 + r() * 0.24;
      let cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d;
      if (push) { const q = push(cx, cz, y + 0.1, rs); if (q) { cx = q[0]; cz = q[1]; } }
      this.cushion(cx, y + rs * 0.3, cz, rs, rs * (0.42 + r() * 0.12), rs * (0.8 + r() * 0.3), Math.floor(r() * 3), clamp);
    }
  }
  // delicate low tuft: 3 crossed upright leaf cards
  tuft(x, y, z, h, clamp) {
    const r = this.r, s = h * 0.5;
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI + r() * 0.4, p = new THREE.Vector3(x, y + s * 0.9, z);
      if (clamp && !clamp(p, s)) return;
      const pn = new THREE.Vector3(Math.cos(a), 0.25, Math.sin(a)).normalize();
      leafCol(0.4 + r() * 0.45, _col);
      this.cardAt(p, pn, s, new THREE.Vector3(0, 1, 0), _col.clone(), (r() - 0.5) * 0.5);
    }
    this.stats.tufts++;
  }
  // continuous planter bed: overlapping smooth moss pillows run along the bed's long axis + sprinkled tufts
  bed([x0, z0, x1, z1], y, clamp, push) {
    const r = this.r, alongX = x1 - x0 >= z1 - z0, Lb = alongX ? x1 - x0 : z1 - z0, Wd = alongX ? z1 - z0 : x1 - x0;
    const rows = Wd > 1.1 ? 2 : 1;
    for (let j = 0; j < rows; j++) {
      const R = Math.min(0.62, Wd / rows * 0.62), step = R * 1.15;
      for (let t = R * 0.6; t < Lb - R * 0.4; t += step * (0.85 + r() * 0.3)) {
        const w = (j + 0.5) / rows * Wd + (r() - 0.5) * Wd / rows * 0.2;
        let cx = alongX ? x0 + t : x0 + w, cz = alongX ? z0 + w : z0 + t;
        if (push) { const q = push(cx, cz, y + 0.1, R * 0.9); if (q) { cx = q[0]; cz = q[1]; } }
        this.cushion(cx, y + 0.02, cz, R * (0.9 + r() * 0.2), R * (0.36 + r() * 0.14), R * (0.85 + r() * 0.2), Math.floor(r() * 3), clamp);
        if (r() < 0.55) this.tuft(cx + (r() - 0.5) * R, y + R * 0.3, cz + (r() - 0.5) * R, 0.2 + r() * 0.12, clamp);
      }
    }
  }
  geometry() {
    const out = {};
    if (this.card.p.length) {
      const g = new THREE.BufferGeometry(), D = this.card;
      g.setAttribute('position', new THREE.Float32BufferAttribute(D.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(D.n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(D.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(D.uv, 2));
      out.cards = g;
    }
    if (this.solid.length) { out.solid = mergeGeometries(this.solid.map(g => g.index ? g.toNonIndexed() : g), false); this.solid.forEach(g => g.dispose()); }
    this.card = { p: [], n: [], c: [], uv: [] }; this.solid = [];
    return out;
  }
}
