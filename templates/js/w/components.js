// 某住宅项目 · Step 4 movable components (data/white.json → floors[f].doors / curtains / glassPartitions / headers, lift):
//   doors    : swing (扇形平开门, pivot on the true hinge), slide (推拉移门, bypass / single / overhead garage), pocket (口袋移门)
//   curtains : pleated double layer per P★19 track — translucent sheer (window side) + warm-neutral blackout (room side)
//   glass    : P★09 frameless shower / WC partitions, 1 cm clear glass on slender 3 cm trims
//   lift     : champagne cab with warm ceiling panel, centre-parting cab + landing doors, guide rails, floor-to-floor ride
// Everything per floor lives in that floor's group (fades / explodes with it) and uses that floor's cloned materials, so
// the night light bake (nightlight.js) lights doors and drapes like the rest of the room.
import * as THREE from 'three';
import { box, bar, merge, flat } from '../geo.js';

const easeIO = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const smooth = t => t * t * (3 - 2 * t);
const clamp01 = v => Math.max(0, Math.min(1, v));
const ORDER = ['B1', '1F', '2F', '3F'];

function mk(geo, mat, { cast = true, recv = true, name = 'comp', edge = null, comp = null } = {}) {
  if (!geo) return null;
  const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = recv; m.name = name;
  if (edge) m.userData.edge = edge; if (comp) m.userData.comp = comp;
  return m;
}

// ---------- one door leaf in local coordinates: along +X from 0 to L, 0…h high, centred on z = 0 ----------
function leaf(L, h, M, kind, comp, { thick = 0.045, frameless = false, panels = 0, handleAt = 'end' } = {}) {
  const g = new THREE.Group();
  const hx = handleAt === 'end' ? L - 0.085 : 0.085;
  if (kind === 'glass') {
    const fz = 0.017, r = frameless ? 0.022 : 0.04, s = frameless ? 0 : 0.035;
    g.add(mk(box(s + 0.002, r, -0.006, L - s - 0.002, h - r, 0.006), M.glass, { cast: false, recv: false, name: 'glass', edge: 'hard', comp }));
    const fr = [box(0, 0, -fz, L, r, fz), box(0, h - r, -fz, L, h, fz)];
    if (!frameless) fr.push(box(0, r, -fz, s, h - r, fz), box(L - s, r, -fz, L, h - r, fz));
    fr.push(box(hx - 0.011, 0.86, -0.052, hx + 0.011, 1.46, 0.052));                     // slim vertical pull bar, both faces
    g.add(mk(merge(fr), M.frame, { name: 'frames', edge: 'soft', comp }));
  } else if (panels) {                                                                      // sectional overhead garage door
    const t = thick, parts = [box(0.02, 0.03, -t / 2 + 0.012, L - 0.02, h - 0.03, t / 2 - 0.012)];
    for (let i = 0; i < panels; i++) parts.push(box(0, i * h / panels + 0.012, -t / 2, L, (i + 1) * h / panels - 0.012, t / 2));
    g.add(mk(merge(parts), M.door, { name: 'door', edge: 'soft', comp }));
  } else {
    g.add(mk(box(0.003, 0.008, -thick / 2, L - 0.003, h, thick / 2), M.door, { name: 'door', edge: 'soft', comp }));
    g.add(mk(box(hx - 0.01, 0.88, -thick / 2 - 0.032, hx + 0.01, 1.24, thick / 2 + 0.032), M.frame, { name: 'frames', comp }));
  }
  return g;
}

// ---------- doors ----------
function buildDoor(d, M, parent, floor) {
  const comp = { type: 'door', id: d.id, floor };
  const ctl = { id: d.id, floor, t: 0, target: 0, label: d.label };
  if (d.kind === 'swing') {
    const pivot = new THREE.Group(); pivot.name = 'door-' + d.id;
    pivot.position.set(d.hinge[0], d.y, d.hinge[1]);
    pivot.add(leaf(d.width, d.h, M, d.mat, comp, { frameless: d.mat === 'glass' && d.h < 2.3 }));
    parent.add(pivot);
    ctl.apply = e => { pivot.rotation.y = -(d.angleClosed + (d.angleOpen - d.angleClosed) * e); };
  } else {
    const [x0, z0] = d.from, [x1, z1] = d.to, L = Math.hypot(x1 - x0, z1 - z0), u = [(x1 - x0) / L, (z1 - z0) / L], n = [-u[1], u[0]];
    const rot = -Math.atan2(u[1], u[0]), dir = d.dir, groups = [];
    const make = (s0, len, off, moving) => {
      const G = new THREE.Group(); G.rotation.y = rot;
      const base = new THREE.Vector3(x0 + u[0] * s0 + n[0] * off, d.y, z0 + u[1] * s0 + n[1] * off);
      G.position.copy(base);
      const glass = d.mat === 'glass';
      G.add(leaf(len, d.h, M, glass ? 'glass' : 'white', comp, { thick: d.thick || (glass ? 0.035 : 0.045), panels: d.up ? 5 : 0, handleAt: Math.sign(dir[0] * u[0] + dir[1] * u[1]) > 0 ? 'start' : 'end' }));
      parent.add(G); groups.push({ G, base, moving });
    };
    if (d.leaves === 2) {                                  // bypass: the leaf behind (against dir) slides over its neighbour
      const half = L / 2, c0 = -(half / 2) * (u[0] * dir[0] + u[1] * dir[1]);
      const firstMoves = c0 > 0 ? false : true;          // centre of leaf 0 lies against dir → it travels
      make(0, half + 0.02, firstMoves ? 0.052 : 0, firstMoves);
      make(half - 0.02, half + 0.02, firstMoves ? 0 : 0.052, !firstMoves);
    } else make(0, L, 0, true);
    ctl.apply = e => {
      for (const { G, base, moving } of groups) {
        if (!moving) continue;
        if (d.up) G.position.set(base.x, base.y + d.travel * e, base.z);
        else G.position.set(base.x + dir[0] * d.travel * e, base.y, base.z + dir[1] * d.travel * e);
      }
    };
  }
  ctl.apply(0);
  return ctl;
}

// ---------- curtains (pleated double layer: translucent sheer + warm-neutral blackout) ----------
const pleated = (n, h) => {
  const g = new THREE.PlaneGeometry(1, h, n * 6, 1);
  g.translate(0.5, h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, 0.048 * Math.sin(x * n * Math.PI * 2) * (0.6 + 0.4 * Math.min(1, x * 6))); }
  g.deleteAttribute('uv'); g.computeVertexNormals();
  return g;
};
function buildCurtain(c, M, parent, floor) {
  const comp = { type: 'curtain', id: c.id, floor };
  const L0 = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), ux = (c.b[0] - c.a[0]) / L0, uz = (c.b[1] - c.a[1]) / L0;
  const h = c.y1 - c.y0 - 0.06, half = L0 / 2 + 0.02, drapes = [], track = [];
  for (const [kind, off, mat] of [['sheer', -0.05, M.drapeS], ['heavy', 0.06, M.drapeH]]) {
    const geo = pleated(Math.max(4, Math.round(half / 0.19)), h);
    for (const end of [0, 1]) {
      const m = new THREE.Mesh(geo, mat); m.name = kind === 'sheer' ? 'drape-sheer' : 'drape';
      const [px, pz] = end ? c.b : c.a, dx = end ? -ux : ux, dz = end ? -uz : uz;
      m.position.set(px + c.n[0] * off, c.y0 + 0.02, pz + c.n[1] * off);
      m.rotation.y = -Math.atan2(dz, dx);
      m.castShadow = false; m.receiveShadow = true; m.userData.comp = comp;
      m.userData.half = half; m.userData.stack = Math.max(0.2, Math.min(0.42, half * (kind === 'heavy' ? 0.15 : 0.12)));
      parent.add(m); drapes.push(m);
    }
    track.push(bar([c.a[0] + c.n[0] * off - ux * 0.04, c.a[1] + c.n[1] * off - uz * 0.04], [c.b[0] + c.n[0] * off + ux * 0.04, c.b[1] + c.n[1] * off + uz * 0.04], c.y1 - 0.035, c.y1 + 0.01, 0.022));
  }
  parent.add(mk(merge(track), M.frame, { name: 'frames', cast: false, comp }));
  const ctl = { id: c.id, floor, t: 1, target: 1 };
  ctl.apply = e => { for (const m of drapes) { m.scale.x = THREE.MathUtils.lerp(m.userData.half, m.userData.stack, e); } };
  ctl.apply(1);
  return ctl;
}

// ---------- glass partitions + door headers ----------
function buildGlassPartitions(list, y0, M, parent) {
  if (!list || !list.length) return;
  const panes = [], trims = [], H = 2.4;
  for (const [x0, z0, x1, z1] of list) {
    const a = [x0, z0], b = [x1, z1], L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L * 0.015, uz = (z1 - z0) / L * 0.015;
    panes.push(bar(a, b, y0 + 0.03, y0 + H - 0.03, 0.012));
    trims.push(bar(a, b, y0, y0 + 0.03, 0.03), bar(a, b, y0 + H - 0.03, y0 + H, 0.03));
    for (const [px, pz] of [a, b]) trims.push(bar([px - ux, pz - uz], [px + ux, pz + uz], y0, y0 + H, 0.03));   // slender end posts
  }
  parent.add(mk(merge(panes), M.glass, { cast: false, recv: false, name: 'glass', edge: 'hard' }));
  parent.add(mk(merge(trims), M.frame, { name: 'frames', edge: 'soft' }));
}
// Step 5 · sealed lintels: one solid white block per opening, door head → wall top, full local wall depth (data probed both
// jambs, ±6 cm into them), plus its own section-cut quad: +Y normal and the same planar world UVs as the wall cap (flat():
// uv = (x, −z)), so the Klein-blue halftone runs on unbroken across every opening and fades with the floor cap
function capQuads(quads, y) {
  const pos = [], nor = [], uv = [];
  for (const q of quads) {
    let [A, B, C, D] = q;
    if ((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) > 0) [B, D] = [D, B];   // CCW seen from +Y
    for (const p of [A, B, C, A, C, D]) { pos.push(p[0], y, p[1]); nor.push(0, 1, 0); uv.push(p[0], -p[1]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
function buildHeaders(list, M, parent, cap) {
  if (!list || !list.length) return 0;
  const parts = [], caps = [];
  for (const h of list) {
    const [s0, s1] = h.s, P = (p, s) => [p[0] + h.n[0] * s, p[1] + h.n[1] * s];
    parts.push(bar(P(h.a, (s0 + s1) / 2), P(h.b, (s0 + s1) / 2), h.y0, h.y1, s1 - s0));
    caps.push([P(h.a, s0), P(h.b, s0), P(h.b, s1), P(h.a, s1)]);
  }
  parent.add(mk(merge(parts), M.white, { name: 'walls', edge: 'hard' }));
  if (cap) { const c = mk(capQuads(caps, list[0].y1 + 0.004), M.cut, { cast: false, name: 'cut' }); c.renderOrder = 0; cap.add(c); }
  return list.length;
}

// ---------- lift ----------
function liftMaterials() {
  const shell = new THREE.MeshStandardMaterial({ color: '#ebe5da', metalness: 0.28, roughness: 0.42, emissive: '#ffdfb8', emissiveIntensity: 0 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#e3e8e8', transparent: true, opacity: 0.2, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide, emissive: '#ffdfb8', emissiveIntensity: 0 });
  const panel = new THREE.MeshStandardMaterial({ color: '#fff6ea', emissive: '#ffdfb8', emissiveIntensity: 0.55, roughness: 0.6, transparent: true, opacity: 0.82, side: THREE.DoubleSide, depthWrite: false });
  const inlay = new THREE.MeshStandardMaterial({ color: '#dcd5c9', roughness: 0.35, emissive: '#ffdfb8', emissiveIntensity: 0 });
  for (const m of [shell, glass, panel, inlay]) { m.userData.base = m.opacity; m.userData.baseT = m.transparent; }
  return { shell, glass, panel, inlay };
}
function buildCab(LM) {
  const g = new THREE.Group(); g.name = 'lift-cab';
  const X = 0.68, Z0 = -0.70, Z1 = 0.62, Hc = 2.36, comp = { type: 'lift' };
  const shell = [
    box(-X, -0.05, Z0, X, 0.03, Z1),                                     // floor plate
    box(-X, 0.03, Z0, X, Hc, Z0 + 0.04),                                 // back wall (north)
    box(-X, 0.03, Z1 - 0.04, -0.41, Hc, Z1), box(0.41, 0.03, Z1 - 0.04, X, Hc, Z1), box(-0.41, 2.2, Z1 - 0.04, 0.41, Hc, Z1),   // front returns + transom
    // ceiling ring (open diffuser in the middle so the cab reads from above) + side frames for the glazed side walls
    box(-X, Hc - 0.05, Z0, X, Hc, Z0 + 0.16), box(-X, Hc - 0.05, Z1 - 0.16, X, Hc, Z1), box(-X, Hc - 0.05, Z0, -X + 0.14, Hc, Z1), box(X - 0.14, Hc - 0.05, Z0, X, Hc, Z1),
    box(-X, 0.03, Z0, -X + 0.035, Hc, Z0 + 0.06), box(-X, 0.03, Z1 - 0.06, -X + 0.035, Hc, Z1), box(X - 0.035, 0.03, Z0, X, Hc, Z0 + 0.06), box(X - 0.035, 0.03, Z1 - 0.06, X, Hc, Z1),
    box(-X, 0.03, Z0, -X + 0.035, 0.12, Z1), box(X - 0.035, 0.03, Z0, X, 0.12, Z1),          // side kick rails
    // rear handrail on two stand-offs
    box(-0.5, 0.88, Z0 + 0.09, 0.5, 0.92, Z0 + 0.13), box(-0.46, 0.88, Z0 + 0.04, -0.43, 0.92, Z0 + 0.1), box(0.43, 0.88, Z0 + 0.04, 0.46, 0.92, Z0 + 0.1),
  ];
  g.add(mk(merge(shell), LM.shell, { name: 'lift', edge: 'soft', comp }));
  g.add(mk(merge([box(-X + 0.035, 0.12, Z0 + 0.06, -X + 0.045, Hc - 0.05, Z1 - 0.06), box(X - 0.045, 0.12, Z0 + 0.06, X - 0.035, Hc - 0.05, Z1 - 0.06)]), LM.glass, { cast: false, recv: false, name: 'glass', comp }));
  g.add(mk(box(-X + 0.14, Hc - 0.035, Z0 + 0.16, X - 0.14, Hc - 0.02, Z1 - 0.16), LM.panel, { cast: false, recv: false, name: 'lift-panel', comp }));
  g.add(mk(box(-0.42, 0.03, -0.45, 0.42, 0.036, 0.38), LM.inlay, { cast: false, name: 'lift', comp }));
  // centre-parting cab doors (south face)
  const doors = [-1, 1].map(s => {
    const G = new THREE.Group();
    G.add(mk(box(s < 0 ? -0.41 : -0.004, 0.03, -0.012, s < 0 ? 0.004 : 0.41, 2.2, 0.012), LM.shell, { name: 'lift', edge: 'soft', comp }));
    G.position.z = 0.645; g.add(G); return { G, s };
  });
  return { g, doors };
}
function buildLanding(f, L, LM, M, parent, cap, opening) {
  const y0 = f === '1F' ? 0 : L.floor, yc = L.ceil, z = 0.925, comp = { type: 'lift' };
  // guide rails on the shaft side walls, landing portal trim, header over the opening
  parent.add(mk(merge([box(-0.748, L.slab0, -0.035, -0.722, yc, 0.035), box(0.722, L.slab0, -0.035, 0.748, yc, 0.035)]), LM.shell, { name: 'lift', cast: false }));
  const [ox0, , ox1] = opening, oz1 = 1.055;
  parent.add(mk(merge([box(ox0 - 0.05, y0, oz1 - 0.01, ox0, y0 + 2.36, oz1 + 0.018), box(ox1, y0, oz1 - 0.01, ox1 + 0.05, y0 + 2.36, oz1 + 0.018), box(ox0 - 0.05, y0 + 2.31, oz1 - 0.01, ox1 + 0.05, y0 + 2.36, oz1 + 0.018)]), LM.shell, { name: 'lift', edge: 'soft' }));
  buildHeaders([{ a: [ox0 - 0.06, 0.8], b: [ox1 + 0.06, 0.8], n: [0, 1], s: [opening[1] - 0.8, opening[3] - 0.8], y0: y0 + 2.31, y1: yc }], M, parent, cap);   // full shaft-wall depth over the landing
  const leaves = [-1, 1].map(s => {
    const G = new THREE.Group();
    G.add(mk(box(s < 0 ? ox0 : -0.006, y0 + 0.004, z - 0.014, s < 0 ? 0.006 : ox1, y0 + 2.31, z + 0.014), LM.shell, { name: 'lift', edge: 'soft', comp }));
    parent.add(G); return { G, s };
  });
  return leaves;
}

// =====================================================================================================================
export function buildComponents({ data, floors, site, siteM, scene }) {
  const doors = [], curtains = [], byId = new Map(), LM = liftMaterials(); let nHeaders = 0;
  for (const f of ORDER) {
    const F = floors[f], D = data.floors[f], g = new THREE.Group(); g.name = 'comps-' + f;
    for (const d of D.doors || []) { const c = buildDoor(d, F.M, g, f); doors.push(c); byId.set('door:' + d.id, c); }
    for (const c of D.curtains || []) { const k = buildCurtain(c, F.M, g, f); curtains.push(k); byId.set('curtain:' + c.id, k); }
    buildGlassPartitions(D.glassPartitions, data.levels[f].floor, F.M, g);
    nHeaders += buildHeaders(D.headers, F.M, g, F.cap);
    F.group.add(g); F.comps = g;
  }
  // site gate (courtyard wall)
  if (data.site.doors) { const g = new THREE.Group(); g.name = 'comps-site'; for (const d of data.site.doors) { const c = buildDoor(d, siteM, g, 'site'); doors.push(c); byId.set('door:' + d.id, c); } site.common.add(g); }

  // lift: one cab in the scene, landing doors + rails per floor (they explode with their floor)
  const Ld = data.lift, cab = buildCab(LM); scene.add(cab.g);
  const landings = {};
  for (const f of ORDER) { landings[f] = buildLanding(f, data.levels[f], LM, floors[f].M, floors[f].comps, floors[f].cap, Ld.opening); nHeaders++; }
  const lift = { s: 1, from: 1, to: 1, phase: 'idle', t: 0, dur: 1, door: 1, night: 0, queue: null };
  const stopY = i => data.levels[ORDER[i]].floor + floors[ORDER[i]].offset;
  const yAt = s => { const k = Math.max(0, Math.min(2, Math.floor(s))), fr = s - k; return stopY(k) + (stopY(k + 1) - stopY(k)) * fr; };
  const aAt = s => { const k = Math.max(0, Math.min(2, Math.floor(s))), fr = s - k, a = i => floors[ORDER[i]].a.floor; return a(k) + (a(k + 1) - a(k)) * fr; };
  function placeLift() {
    cab.g.position.y = yAt(lift.s);
    const e = smooth(clamp01(lift.door));
    for (const { G, s } of cab.doors) G.position.x = s * 0.395 * e;
    const at = Math.round(lift.s), parked = Math.abs(lift.s - at) < 1e-3 && lift.phase !== 'moving';
    ORDER.forEach((f, i) => { const o = parked && i === at ? e : 0; for (const { G, s } of landings[f]) G.position.x = s * 0.5 * o; });
    // fade with the floor the cab is passing through (no cab floating over a cut)
    const a = aAt(lift.s);
    for (const m of Object.values(LM)) { const base = m.userData.base ?? 1, t = m.userData.baseT || a < 0.995; if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } m.opacity = base * a; if (!m.userData.baseT) m.depthWrite = a > 0.6; }
    cab.g.visible = a > 0.01;
  }
  function setLiftFloor(f, snap = false) {
    const i = ORDER.indexOf(f); if (i < 0) return;
    if (snap) { Object.assign(lift, { s: i, from: i, to: i, phase: 'idle', door: 1, queue: null }); placeLift(); return; }
    if (lift.phase === 'idle' && Math.abs(lift.s - i) < 1e-3) { if (lift.door < 1) lift.phase = 'opening'; return; }
    if (lift.phase === 'moving') { lift.queue = i; return; }
    lift.to = i; lift.phase = lift.door > 0 ? 'closing' : 'start';
  }
  function stepLift(dt) {
    const ph = lift.phase;
    if (ph === 'closing') { lift.door -= dt / 0.75; if (lift.door <= 0) { lift.door = 0; lift.phase = 'start'; } }
    else if (ph === 'start') { lift.from = lift.s; lift.t = 0; lift.dur = 1.1 + Math.abs(data.levels[ORDER[lift.to]].floor - data.levels[ORDER[Math.round(lift.from)]].floor) * 0.32; lift.phase = 'moving'; }
    else if (ph === 'moving') {
      lift.t += dt / lift.dur; const k = Math.min(1, lift.t); lift.s = lift.from + (lift.to - lift.from) * easeIO(k);
      if (k >= 1) { lift.s = lift.to; if (lift.queue !== null && lift.queue !== lift.to) { lift.to = lift.queue; lift.queue = null; lift.phase = 'start'; } else { lift.queue = null; lift.phase = 'opening'; } }
    } else if (ph === 'opening') { lift.door += dt / 0.9; if (lift.door >= 1) { lift.door = 1; lift.phase = 'idle'; } }
    placeLift();
    return ph !== 'idle';
  }

  // ---------- unified controller ----------
  const setAll = (list, v) => { for (const c of list) c.target = clamp01(v); };
  function stepList(list, dur, dt) {
    let moving = false;
    for (const c of list) {
      if (c.t === c.target) continue;
      const d = Math.sign(c.target - c.t); c.t += d * dt / dur;
      if ((d > 0 && c.t > c.target) || (d < 0 && c.t < c.target)) c.t = c.target;
      c.apply(easeIO(c.t)); moving = true;
    }
    return moving;
  }
  const snapList = list => { for (const c of list) { c.t = c.target; c.apply(easeIO(c.t)); } };
  const api = {
    doors, curtains, lift, cab: cab.g,
    setDoors(v, snap) { setAll(doors, v); if (snap) snapList(doors); },
    setDoor(id, v, snap) { const c = byId.get('door:' + id); if (!c) return false; c.target = clamp01(v); if (snap) snapList([c]); return true; },
    setCurtains(v, snap) { setAll(curtains, v); if (snap) snapList(curtains); },
    setCurtain(id, v, snap) { const c = byId.get('curtain:' + id); if (!c) return false; c.target = clamp01(v); if (snap) snapList([c]); return true; },
    toggle(comp) {
      if (comp.type === 'lift') { api.cycleLift(); return; }
      const c = byId.get(comp.type + ':' + comp.id); if (!c) return;
      c.target = c.target > 0.5 ? 0 : 1;
    },
    setLiftFloor, cycleLift() { const i = (Math.round(lift.phase === 'moving' ? lift.to : lift.s) + 1) % ORDER.length; setLiftFloor(ORDER[i]); return ORDER[i]; },
    get liftFloor() { return ORDER[Math.round(lift.phase === 'idle' || lift.phase === 'opening' ? lift.s : lift.to)]; },
    get doorsOpen() { return doors.reduce((s, c) => s + c.target, 0) / Math.max(1, doors.length); },
    get curtainsOpen() { return curtains.reduce((s, c) => s + c.target, 0) / Math.max(1, curtains.length); },
    get busy() { return lift.phase !== 'idle' || doors.some(c => c.t !== c.target) || curtains.some(c => c.t !== c.target); },
    setNight(k) {                                           // warm cab light, stronger after dark
      LM.panel.emissiveIntensity = 0.55 + k * 2.4; LM.shell.emissiveIntensity = k * 0.16; LM.inlay.emissiveIntensity = k * 0.22; LM.glass.emissiveIntensity = k * 0.35;
    },
    place: placeLift,
    step(dt) { const a = stepList(doors, 1.1, dt), b = stepList(curtains, 1.4, dt), c = stepLift(dt); return a || b || c; },
    counts() {
      const k = {}; for (const f of ORDER) for (const d of data.floors[f].doors || []) k[d.kind] = (k[d.kind] || 0) + 1;
      return { doors: doors.length, headers: nHeaders, byKind: k, site: (data.site.doors || []).length, curtains: curtains.length, glassPartitions: ORDER.reduce((s, f) => s + (data.floors[f].glassPartitions || []).length, 0) };
    },
  };
  placeLift();
  return api;
}
