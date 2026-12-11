// Universal, typology-aware 3D gallery scene builder (replaces project-specific b1f.js).
// Driven 100% by data/white.json — supports:
//   - flat   : slab-building / high-rise apartment (clean museum plinth; zero invented lawns/walls; optional CAD-backed terrace only)
//   - duplex : multi-floor apartment / stacked duplex
//   - villa  : detached villa with courtyard boundary walls, lawn, paving, pools, and Oriental layered foliage
// Enforces aesthetic spec: Klein-blue halftone caps on walls + window/door headers, 5 cm stone window sills,
// ceiling-flush tall cabinets, Style D leaf-card canopies (NEVER spheres), and Clearance anti-clipping.
import * as THREE from 'three';
import { extrude, flat, bar, box, merge, shapeWithHoles, pip } from '../geo.js';
import { furnitureGeometry, glazing, balustrade, loungerCushions } from './build.js';
import { buildStairs } from '../stairs.js';
import { orientalTree } from '../trees.js';
import { Foliage, leafDepthMaterial } from './foliage.js';
import { makeInWall, openingFrame } from './openings.js';
import { siteClearance, floorClearance } from './clearance.js';
import { capQuads } from './components.js';
import { flowLines, figures } from './graphics.js';

const mesh = (geo, mat, { cast = true, recv = true, name = '', edge = null } = {}) => {
  if (!geo) return null;
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = recv;
  if (name) m.name = name;
  if (edge) m.userData.edge = edge;
  return m;
};

const planarUV = (g, k = 1) => {
  if (!g) return g;
  const p = g.attributes.position, uv = g.attributes.uv;
  if (uv) for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / k, p.getZ(i) / k);
  return g;
};

// Build Style-D Oriental layered trees + moss cushions using Foliage.pad() + leafMaterial() + leafDepthMaterial() + Clearance.
function buildStyleDGreenery(trees, shrubs, planterBeds, yDefault, clear, M, seed = 23) {
  const g = new THREE.Group(); g.name = 'greenery';
  const fol = new Foliage(seed);
  const trunks = [];

  for (const t of trees || []) {
    const [x, z, H, W, stems] = Array.isArray(t)
      ? [t[0], t[1], t[2] ?? 3.6, t[3] ?? 2.4, t[4] ?? 3]
      : [t.x, t.z, t.H ?? 3.6, t.W ?? 2.4, t.stems ?? 3];
    const y = (Array.isArray(t) ? t[5] : t.y) ?? yDefault;
    const local = clear ? clear.near(x, z, Math.max(W, H) + 1.5) : null;
    const tr = orientalTree({ x, y, z, H, W, stems, rnd: fol.r, clear: local });
    trunks.push(tr.geo);
    const clampFn = local
      ? (v, margin) => {
          const [cx, cz] = local.clamp(x, z, v.x, v.y, v.z, margin, 0.08);
          v.x = cx; v.z = cz;
          return true;
        }
      : null;
    const pushFn = local ? (px, pz, py, rad) => local.pushOut(px, pz, py, rad, 0.1) : null;
    for (const p of tr.pads) fol.pad(p, clampFn, 1.3);
    fol.skirt(x, y, z, Math.min(0.62, W * 0.24), 4, clampFn, pushFn);
  }

  for (const s of shrubs || []) {
    const [x, z, size] = Array.isArray(s) ? [s[0], s[1], s[2] ?? 0.45] : [s.x, s.z, s.size ?? 0.45];
    const y = (Array.isArray(s) ? s[3] : s.y) ?? yDefault;
    const local = clear ? clear.near(x, z, size + 1.5) : null;
    const clampFn = local ? (v, m) => { const q = local.pushOut(v.x, v.z, v.y, m, 0.05); if (q) { v.x = q[0]; v.z = q[1]; } return true; } : null;
    const pushFn = local ? (px, pz, py, rad) => local.pushOut(px, pz, py, rad, 0.05) : null;
    fol.shrub(x, y, z, size, clampFn, pushFn);
  }

  for (const b of planterBeds || []) {
    const [x0, z0, x1, z1, yOpt] = b;
    const by = yOpt ?? yDefault;
    const local = clear ? clear.near((x0 + x1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0) + 1.5) : null;
    const clampFn = local ? (v, m) => { const q = local.pushOut(v.x, v.z, v.y, m, 0.05); if (q) { v.x = q[0]; v.z = q[1]; } return true; } : null;
    const pushFn = local ? (px, pz, py, rad) => local.pushOut(px, pz, py, rad, 0.05) : null;
    fol.bed([x0, z0, x1, z1], by, clampFn, pushFn);
  }

  if (trunks.length) {
    const tg = merge(trunks);
    if (tg) g.add(mesh(tg, M.tree, { name: 'trees' }));
  }
  const fg = fol.geometry();
  if (fg.solid) g.add(mesh(fg.solid, M.moss, { name: 'moss' }));
  if (fg.cards) {
    const cm = mesh(fg.cards, M.leaf, { name: 'leaf-cards' });
    cm.customDepthMaterial = leafDepthMaterial();
    g.add(cm);
  }
  return g;
}

// Build windows with sill wall, header wall + unbroken Klein-blue halftone cap, 5 cm stone sill, mullions, glazing
function buildWindows(winList, y0, yc, M, parent, cap, inW = null) {
  if (!winList || !winList.length) return;
  const solidWalls = [], panes = [], frames = [], sills = [], caps = [];

  for (const w of winList) {
    const a = w.a, b = w.b, t = w.t || 0.2;
    const sill = y0 + (w.sill ?? 0.9);
    const top = y0 + (w.top ?? Math.min(yc - y0 - 0.35, 2.45));
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    if (L < 0.1) continue;
    const ux = dx / L, uz = dz / L, nx = -uz, nz = ux;

    // closure pass: spandrel + lintel centred on the real wall, as deep as the jambs, running into the jamb masses
    let q = null;
    const fr = inW ? openingFrame(inW, a, b, t) : null;
    if (fr && (fr.jA || fr.jB) && fr.hi - fr.lo > 0.06) {
      const P = fr.at, s0 = fr.jA ? fr.sA - fr.extA : 0, s1 = fr.jB ? fr.sB + fr.extB : L;
      q = [P(s0, fr.lo), P(s1, fr.lo), P(s1, fr.hi), P(s0, fr.hi)];
    }
    if (!q) {
      const ht = t / 2;
      q = [
        [a[0] - nx * ht, a[1] - nz * ht],
        [b[0] - nx * ht, b[1] - nz * ht],
        [b[0] + nx * ht, b[1] + nz * ht],
        [a[0] + nx * ht, a[1] + nz * ht],
      ];
    }
    if (sill > y0 + 0.03) solidWalls.push(extrude([q], y0, sill));
    if (top < yc - 0.02) {
      solidWalls.push(extrude([q], top, yc));
      caps.push(q);
    }
    panes.push(bar(a, b, sill + 0.03, top - 0.03, 0.02));
    frames.push(bar(a, b, sill, sill + 0.045, 0.065), bar(a, b, top - 0.045, top, 0.065));
    const n = Math.max(1, Math.round(L / 1.2));
    for (let i = 0; i <= n; i++) {
      const px = a[0] + dx * i / n, pz = a[1] + dz * i / n;
      frames.push(bar([px - ux * 0.025, pz - uz * 0.025], [px + ux * 0.025, pz + uz * 0.025], sill, top, 0.065));
    }
    // 5 cm projecting stone sill
    sills.push(bar(a, b, sill - 0.025, sill + 0.025, t + 0.10));
  }

  if (solidWalls.length) parent.add(mesh(merge(solidWalls), M.white, { name: 'walls', edge: 'hard' }));
  if (panes.length) parent.add(mesh(merge(panes), M.glass, { cast: false, recv: false, name: 'glass' }));
  if (frames.length) parent.add(mesh(merge(frames), M.frame, { name: 'frames', edge: 'soft' }));
  if (sills.length) parent.add(mesh(merge(sills), M.sill || M.white, { name: 'sills', edge: 'soft' }));
  if (cap && caps.length) cap.add(mesh(capQuads(caps, yc + 0.004), M.cut, { cast: false, name: 'cut' }));
}

export function buildGenericFloor(data, f, M, { nextFloor } = {}) {
  const F = data.floors[f], L = data.levels[f];
  const g = new THREE.Group(); g.name = 'floor-' + f;
  const cap = new THREE.Group(); cap.name = 'cap-' + f;
  const roof = new THREE.Group(); roof.name = 'roof-' + f;
  const y0 = L.floor, yc = L.ceil, slab0 = L.slab0 ?? (y0 - 0.24);
  const add = o => { if (o) g.add(o); return o; };

  add(mesh(extrude(F.slab, slab0, y0), M.white, { name: 'slab', edge: 'soft' }));
  add(mesh(flat(F.inner, y0 + 0.006), M.floor, { cast: false, name: 'floor' }));
  add(mesh(extrude(F.walls, y0, yc), M.white, { name: 'walls', edge: 'hard' }));
  const wallCap = mesh(flat(F.walls, yc + 0.004), M.cut, { cast: false, name: 'cut' });
  if (wallCap) cap.add(wallCap);
  g.add(cap);

  if (F.low && F.low.length) add(mesh(extrude(F.low, y0, y0 + 1.05), M.white, { name: 'low', edge: 'hard' }));

  // Raised platforms (地台) with optional step
  for (const pf of F.platforms || []) {
    const h = pf.h ?? 0.16;
    if (pf.loop) {
      add(mesh(extrude([pf.loop], y0, y0 + h), M.white, { name: 'platform', edge: 'soft' }));
      add(mesh(flat([pf.loop], y0 + h + 0.005), M.floor, { cast: false, name: 'floor' }));
    } else if (pf.rect) {
      const [x0, z0, x1, z1] = pf.rect;
      add(mesh(box(x0, y0, z0, x1, y0 + h, z1), M.white, { name: 'platform', edge: 'soft' }));
      add(mesh(box(x0, y0 + h, z0, x1, y0 + h + 0.005, z1), M.floor, { cast: false, name: 'floor' }));
    }
    if (pf.step) {
      const [sx0, sz0, sx1, sz1] = pf.step;
      add(mesh(box(sx0, y0, sz0, sx1, y0 + h * 0.5, sz1), M.white, { name: 'step', edge: 'soft' }));
    }
  }

  // Windows (silled) vs full-height glazing
  buildWindows(F.windows, y0, yc, M, g, cap, makeInWall(F.walls || []));
  if (F.glass && F.glass.length) {
    // Only extrude glass segments that aren't already in F.windows
    const segs = F.glass.filter(s => Array.isArray(s) && s.length >= 4);
    const winSet = new Set((F.windows || []).map(w => `${w.a[0]},${w.a[1]},${w.b[0]},${w.b[1]}`));
    const fullH = segs.filter(s => !winSet.has(`${s[0]},${s[1]},${s[2]},${s[3]}`));
    if (fullH.length) {
      const gz = glazing(fullH, y0, yc);
      add(mesh(gz.panes, M.glass, { cast: false, recv: false, name: 'glass' }));
      add(mesh(gz.frames, M.frame, { name: 'frames', edge: 'soft' }));
    }
  }

  // Balustrades
  if (F.rail && F.rail.length) {
    const polys = F.rail.map(r => Array.isArray(r) ? r : r.p).filter(Boolean);
    if (polys.length) {
      const b = balustrade(polys, y0);
      add(mesh(b.glass, M.glass, { cast: false, recv: false, name: 'glass' }));
      add(mesh(b.cap, M.frame, { name: 'rail', edge: 'soft' }));
    }
  }

  // Furniture (ceiling-flush tall cabinets + optional raised platform elevation)
  const furnList = F.furniture || [];
  if (furnList.length) {
    const onPlatform = [];
    const onMain = [];
    for (const item of furnList) {
      const [, x, z] = item;
      let matched = null;
      for (const pf of F.platforms || []) {
        if (pf.rect) {
          const [x0, z0, x1, z1] = pf.rect;
          if (x >= x0 && x <= x1 && z >= z0 && z <= z1) { matched = pf.h ?? 0.16; break; }
        } else if (pf.loop && pip(pf.loop, x, z)) {
          matched = pf.h ?? 0.16; break;
        }
      }
      if (matched !== null) onPlatform.push({ item, h: matched });
      else onMain.push(item);
    }
    if (onMain.length) {
      add(mesh(furnitureGeometry(onMain, y0 + 0.006, { tallTop: yc }), M.furn, { name: 'furniture', edge: 'soft' }));
      const pads = loungerCushions(onMain, y0 + 0.006);
      if (pads) add(mesh(pads, M.linen || M.furn, { name: 'cushions' }));
    }
    // Group platform furniture by height
    const byH = new Map();
    for (const { item, h } of onPlatform) {
      if (!byH.has(h)) byH.set(h, []);
      byH.get(h).push(item);
    }
    for (const [h, list] of byH) {
      add(mesh(furnitureGeometry(list, y0 + h + 0.006, { tallTop: yc }), M.furn, { name: 'furniture', edge: 'soft' }));
      const pads = loungerCushions(list, y0 + h + 0.006);
      if (pads) add(mesh(pads, M.linen || M.furn, { name: 'cushions' }));
    }
  }

  // Stairs
  if (F.stairs && F.stairs.length) {
    const H = nextFloor !== undefined ? nextFloor - y0 : yc - y0;
    add(buildStairs(F.stairs, y0, H, { plaster: M.stair, tread: M.tread || M.stair, glass: M.glass }));
  }

  // Floor-level planters & terrace trees (with floorClearance)
  if ((F.planters && F.planters.length) || (F.trees && F.trees.length)) {
    const fc = floorClearance(data, f);
    const beds = [];
    for (const p of F.planters || []) {
      const [x0, z0, x1, z1, hOpt] = p;
      const ph = hOpt ?? 0.42;
      add(mesh(box(x0, y0, z0, x1, y0 + ph, z1), M.white, { name: 'planters', edge: 'soft' }));
      add(mesh(box(x0 - 0.03, y0 + ph, z0 - 0.03, x1 + 0.03, y0 + ph + 0.035, z1 + 0.03), M.coping || M.frame, { name: 'coping', edge: 'soft' }));
      beds.push([x0 + 0.06, z0 + 0.06, x1 - 0.06, z1 - 0.06, y0 + ph + 0.02]);
    }
    add(buildStyleDGreenery(F.trees || [], F.shrubs || [], beds, y0, fc, M, 31 + f.length));
  }

  if (F.flows && F.flows.length) add(flowLines(F.flows, y0 + 0.022, M.flow, { width: 0.075, dash: 0.34, gap: 0.26, head: 0.5 }));
  if (F.figures && F.figures.length) add(figures(F.figures, y0 + 0.006, M.fig));

  // Horizontal glazed skylights / walk-on glass over light wells: [x0, z0, x1, z1] (CAD glazing grid)
  for (const [x0, z0, x1, z1] of F.skylights || []) {
    add(mesh(box(x0, y0 - 0.035, z0, x1, y0 - 0.01, z1), M.glass, { cast: false, recv: false, name: 'glass' }));
    const fr = [box(x0, y0 - 0.06, z0, x0 + 0.06, y0, z1), box(x1 - 0.06, y0 - 0.06, z0, x1, y0, z1),
      box(x0, y0 - 0.06, z0, x1, y0, z0 + 0.06), box(x0, y0 - 0.06, z1 - 0.06, x1, y0, z1)];
    const n = Math.max(1, Math.round((z1 - z0) / 1.17));
    for (let i = 1; i < n; i++) { const z = z0 + (z1 - z0) * i / n; fr.push(box(x0, y0 - 0.06, z - 0.025, x1, y0, z + 0.025)); }
    add(mesh(merge(fr), M.frame, { name: 'frames', edge: 'soft' }));
  }

  // Optional roof slab
  if (F.roof) {
    const loops = Array.isArray(F.roof) ? F.roof : F.roof.slab;
    const ry0 = Array.isArray(F.roof) ? yc : F.roof.y[0];
    const ry1 = Array.isArray(F.roof) ? yc + 0.35 : F.roof.y[1];
    if (loops && loops.length) {
      const rm = mesh(extrude(loops, ry0, ry1), M.roof || M.white, { name: 'roof', edge: 'hard' });
      if (rm) roof.add(rm);
    }
  }

  return { group: g, roof, cap };
}

export function buildGenericSite(data, M) {
  const typology = data.meta?.typology || 'flat';
  const S = data.site || {};
  const firstKey = Object.keys(data.floors)[0];
  const baseLevel = data.levels['1F'] || data.levels[firstKey];
  const GR = S.groundY ?? baseLevel.ground ?? (baseLevel.slab0 ?? -0.22);

  const closed = new THREE.Group(); closed.name = 'ground-closed';
  const pit = new THREE.Group(); pit.name = 'ground-pit';
  const common = new THREE.Group(); common.name = 'site-common';
  const veg = new THREE.Group(); veg.name = 'site-veg';

  // Clean endless matte architectural table / shadow catcher
  const groundGeo = new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2);
  const gm = mesh(groundGeo, M.ground, { cast: false, recv: true, name: 'ground' });
  gm.position.y = GR - 0.012;
  // site.groundHoles: CAD-drawn openings in grade (sunken courts, light wells) → 'closed' ground gets real holes;
  // the solid plane stays available as 'pit' for explode / basement cut views
  if (S.groundHoles && S.groundHoles.length) {
    const E = 1200, sh = shapeWithHoles([[-E, -E], [E, -E], [E, E], [-E, E]], S.groundHoles);
    const hg = new THREE.ShapeGeometry(sh, 8).rotateX(-Math.PI / 2);
    const hm = mesh(hg, M.ground, { cast: false, recv: true, name: 'ground' });
    hm.position.y = GR - 0.012;
    closed.add(hm);
  } else closed.add(gm.clone());
  pit.add(gm);
  // site.retaining: [{ y0, y1, loops }] — below-grade retaining walls around sunken courts (CAD wall lines)
  for (const r of S.retaining || []) common.add(mesh(extrude(r.loops, r.y0, r.y1), M.white, { name: 'retaining', edge: 'hard' }));

  // Typology-aware outdoor elements:
  // For 'flat': ONLY render explicitly CAD-declared terrace/deck/water/planters/trees (ZERO invented lawns or villa walls!)
  const terraceLoops = [...(S.terrace || []), ...(S.deck || [])];
  if (terraceLoops.length) {
    common.add(mesh(extrude(terraceLoops, GR, (baseLevel.floor ?? 0) - 0.02), M.pave, { name: 'terrace', edge: 'soft' }));
  }
  if (S.paving && S.paving.length) {
    common.add(mesh(extrude(S.paving, GR, GR + 0.05), M.pave, { name: 'paving', edge: 'soft' }));
  }

  // Villa / duplex lawn & courtyard boundary walls (strictly skipped for flat)
  if (typology !== 'flat') {
    if (S.lawn && S.lawn.length) {
      const lg = planarUV(flat(S.lawn, GR + 0.008), 2.0);
      if (lg) common.add(mesh(lg, M.lawn, { cast: false, name: 'lawn' }));
    }
    if (S.gravel && S.gravel.length) {
      const gg = planarUV(flat(S.gravel, GR + 0.006), 1.5);
      if (gg) common.add(mesh(gg, M.gravel, { cast: false, name: 'gravel' }));
    }
    if (S.boundary && S.boundary.length) {
      const wh = S.wallH ?? 2.0;
      common.add(mesh(extrude(S.boundary, GR, GR + wh), M.white, { name: 'boundary', edge: 'hard' }));
    }
  }

  // Water features (CAD-drawn only)
  for (const p of S.pools || []) {
    if (Array.isArray(p) && typeof p[0] === 'number') {
      const [x0, z0, x1, z1] = p;
      const wy = (baseLevel.floor ?? 0) - 0.02;
      common.add(mesh(box(x0, GR, z0, x1, wy - 0.04, z1), M.poolFloor || M.pave, { cast: false, name: 'pool-floor' }));
      common.add(mesh(box(x0, wy - 0.04, z0, x1, wy, z1), M.water, { cast: false, recv: false, name: 'water' }));
      const rim = 0.05;
      common.add(mesh(merge([
        box(x0 - rim, wy - 0.06, z0 - rim, x0, wy + 0.02, z1 + rim),
        box(x1, wy - 0.06, z0 - rim, x1 + rim, wy + 0.02, z1 + rim),
        box(x0, wy - 0.06, z0 - rim, x1, wy + 0.02, z0),
        box(x0, wy - 0.06, z1, x1, wy + 0.02, z1 + rim),
      ]), M.coping || M.white, { name: 'pool-rim', edge: 'soft' }));
    } else if (Array.isArray(p) && Array.isArray(p[0])) {
      common.add(mesh(flat([p], GR + 0.02), M.water, { cast: false, recv: false, name: 'water' }));
    }
  }

  // Planters + Style D Oriental foliage (clamped via Clearance)
  const planterBeds = [];
  for (const b of S.planters || []) {
    const [x0, z0, x1, z1, hOpt] = b;
    const ph = hOpt ?? 0.32;
    const py0 = (baseLevel.floor ?? 0) - 0.02;
    common.add(mesh(box(x0, py0, z0, x1, py0 + ph, z1), M.white, { name: 'planter', edge: 'soft' }));
    common.add(mesh(box(x0 - 0.03, py0 + ph, z0 - 0.03, x1 + 0.03, py0 + ph + 0.035, z1 + 0.03), M.coping || M.frame, { name: 'coping', edge: 'soft' }));
    planterBeds.push([x0 + 0.06, z0 + 0.06, x1 - 0.06, z1 - 0.06, py0 + ph + 0.02]);
  }

  if ((S.trees && S.trees.length) || (S.shrubs && S.shrubs.length) || planterBeds.length) {
    const clear = siteClearance(data);
    const treeY = typology === 'flat' ? ((baseLevel.floor ?? 0) - 0.02) : GR;
    veg.add(buildStyleDGreenery(S.trees || [], S.shrubs || [], planterBeds, treeY, clear, M, 23));
  }

  // Grounded site furniture (e.g. driveway cars so they stay on the ground when floors explode)
  if (S.furniture && S.furniture.length) {
    common.add(mesh(furnitureGeometry(S.furniture, GR + 0.05), M.furn, { name: 'site-furniture', edge: 'soft' }));
  }

  // Outdoor rail / low terrace edging
  if (S.rail && S.rail.length) {
    const polys = S.rail.map(r => Array.isArray(r) ? r : r.p).filter(Boolean);
    if (polys.length) {
      const b = balustrade(polys, (baseLevel.floor ?? 0) - 0.02);
      common.add(mesh(b.glass, M.glass, { cast: false, recv: false, name: 'glass' }));
      common.add(mesh(b.cap, M.frame, { name: 'rail', edge: 'soft' }));
    }
  }

  return { closed, pit, common, veg };
}
