// Geometry helpers: plan loops [[x, z], ...] (metres, z = south) → three.js geometry.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const area = L => L.reduce((s, p, i) => { const q = L[(i + 1) % L.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
export function pip(L, x, z) {
  let c = false;
  for (let a = 0, b = L.length - 1; a < L.length; b = a++) { const [xa, za] = L[a], [xb, zb] = L[b]; if ((za > z) !== (zb > z) && x < (xb - xa) * (z - za) / (zb - za) + xa) c = !c; }
  return c;
}
const clean = L => L.filter((p, i) => { const q = L[(i + 1) % L.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4; });

// Group loops into shapes with holes. flip=true maps z→-y (for extrusion rotated -90° about X).
export function toShapes(loops, flip = true) {
  const items = loops.map(clean).filter(L => L.length >= 3).map(L => ({ L, a: area(L) }));
  if (!items.length) return [];
  const big = items.reduce((m, it) => Math.abs(it.a) > Math.abs(m.a) ? it : m);
  const s = Math.sign(big.a);
  const v = ([x, z]) => new THREE.Vector2(x, flip ? -z : z);
  const outers = items.filter(it => Math.sign(it.a) === s).map(o => ({ o, sh: new THREE.Shape(o.L.map(v)), ar: Math.abs(o.a) }));
  for (const h of items.filter(it => Math.sign(it.a) !== s)) {
    const [x, z] = h.L[0];
    let best = null;
    for (const O of outers) if (pip(O.o.L, x, z) && (!best || O.ar < best.ar)) best = O;
    if (best) best.sh.holes.push(new THREE.Path(h.L.map(v)));
  }
  return outers.map(O => O.sh);
}
// Explicit outer + holes (outer loops listed separately from hole loops)
export function shapeWithHoles(outer, holes, flip = true) {
  const v = ([x, z]) => new THREE.Vector2(x, flip ? -z : z);
  const sh = new THREE.Shape(clean(outer).map(v));
  for (const h of holes) sh.holes.push(new THREE.Path(clean(h).map(v)));
  return sh;
}

// Prism from y0 to y1
export function extrude(loopsOrShapes, y0, y1, opt = {}) {
  const shapes = loopsOrShapes[0] instanceof THREE.Shape ? loopsOrShapes : toShapes(loopsOrShapes);
  if (!shapes.length) return null;
  const g = new THREE.ExtrudeGeometry(shapes, { depth: y1 - y0, bevelEnabled: !!opt.bevel, bevelSize: opt.bevel || 0, bevelThickness: opt.bevel || 0, bevelSegments: 1, curveSegments: 4 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return g;
}
// Flat surface at height y, facing up (default) or down
export function flat(loops, y, down = false) {
  const shapes = toShapes(loops, !down);
  if (!shapes.length) return null;
  const g = new THREE.ShapeGeometry(shapes);
  g.rotateX(down ? Math.PI / 2 : -Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}
// Box spanning plan points a→b (centre line), thickness t, from y0 to y1
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
export function bar(a, b, y0, y1, t) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
  if (L < 1e-3) return null;
  const g = new THREE.BoxGeometry(L, y1 - y0, t);
  _q.setFromEuler(_e.set(0, -Math.atan2(dz, dx), 0));
  _m.compose(new THREE.Vector3((a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2), _q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(_m);
  return g;
}
export function box(x0, y0, z0, x1, y1, z1) {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}
export function merge(list) {
  const gs = list.filter(Boolean).map(g => g.index ? g.toNonIndexed() : g);
  if (!gs.length) return null;
  // normalise attribute sets (ShapeGeometry / ExtrudeGeometry / BoxGeometry all have position, normal, uv)
  const keep = ['position', 'normal', 'uv'].filter(k => gs.every(g => g.attributes[k]));       // attributes common to all
  for (const g of gs) for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
  const m = mergeGeometries(gs, false);
  gs.forEach(g => g.dispose());
  return m;
}
