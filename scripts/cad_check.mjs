#!/usr/bin/env node
// CAD-consistency hard gate: compares data/white.json against the extracted CAD vectors, floor by floor.
// validate_white.mjs only checks the JSON against itself (schema, furniture centre inside the slab, …), so a model full
// of hand-typed coordinates, invented walls and invented gardens still passes it with 0 errors. This script measures
// the model against the drawing and FAILS when geometry has no CAD ink behind it.
//
// Usage
//   node scripts/cad_check.mjs data/white.json [--cad-dir debug] [--cal data/cal.json] [--roles roles.json] [--floor 1F]
//   CAD files: <cad-dir>/cad_<F>.json from extract_dxf_layers.py (world frame preferred). Raw-frame files are mapped
//   with cal.json floors[F] = { cx, cy } (x − cx, −(y − cy)).
//   Layer roles default to name patterns (墙/WALL, 窗/WIN, 门/DOOR, 楼梯/STAIR, 家具|洁具/FURN, 绿植|景观/PLANT);
//   override with --roles or cal.json "roles": { wall: ["A-WALL", …], window: [...], … } (exact names or /regex/).
//
// Checks (E = error → exit 1, W = warning)
//   walls      E CAD wall line ≥ 1.2 m with no model wall / opening / rail on it          (missed / clipped walls)
//              E model wall ≥ 1.0 m with no CAD wall line under it                           (invented walls)
//              E solid wall mass thicker than 0.8 m                                          (room filled in as wall)
//   furniture  E per floor: median outline fit < 90 % or < 80 % of boxes on their CAD symbol   (hand-guessed coords)
//              W per item: outline fit < 50 % (ellipse outline for ovalTub / round* types)
//              W per item: ≥ 1 m of CAD furniture ink just outside the box and in no other box (box cuts its symbol)
//              E per item: box rotated off the wall axis while its symbol's lines run square to the walls (crooked box)
//   CAD JSON   E ink edited after extraction (digest) ; E wall ink crossing the floor-box edge (plan cut off)
//              cal.json "outside": [{box, why}] drops a confirmed out-of-scope region and prints it as a WARN
//              E OBB overlapping walls > 12 % of its area; a rug crossing any wall               (through-wall furniture)
//              W CAD furniture symbol ≥ 0.35 m² not covered by any model OBB                  (missed fixtures / rooms)
//              W ≥ 6 m of CAD furniture ink under no model box (piece-wise, so a run touching a bed still counts)
//              E X-marked box (two bisecting diagonals) on a furniture layer with no model box  (skipped tall cabinets)
//   doors      E multi-leaf slide whose dir is not along the opening, or travel > stack space (leaf leaves the opening)
//              E swing door whose matching CAD arc sweeps to the other side                   (door opens the wrong way)
//              E swing door whose closed leaf is not the arc end lying in the CAD wall gap     (hinge/jamb from wrong arc end)
//              W swing door with no CAD arc at its hinge
//   stairs     E CAD stair ink but no floors[F].stairs ;  W stair built from a template type ('u', 'spiral') instead
//              of CAD tread polygons ('treads') ;  E 'treads' step outside the CAD stair ink / non-monotonic numbering
//   glazing    E CAD window line ≥ 0.8 m running inside a solid model wall (walled-up window / balcony glass)
//              W all CAD windows modelled as full-height glass (no windows[] with sills)
//   site       E lawn / boundary / pool edge with < 55 % CAD ink along it on the grade floor  (invented garden)
//              E tree with no CAD planting symbol within 0.8 m (any typology, villa included)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { makeGrid } from './grid.mjs';
import { readArc } from './door_sense.mjs';
import { makeRoleOf, EXCLUDE } from './roles.mjs';

const argv = process.argv.slice(2);
const file = argv.find(a => !a.startsWith('--') && !argv[argv.indexOf(a) - 1]?.startsWith('--'));
const opt = k => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : null; };
if (!file) { console.error('Usage: node scripts/cad_check.mjs data/white.json [--cad-dir debug] [--cal data/cal.json] [--roles roles.json] [--floor F]'); process.exit(2); }
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const root = path.resolve(path.dirname(file), '..');
const cadDir = path.resolve(opt('cad-dir') || path.join(root, 'debug'));
const calPath = opt('cal') || path.join(path.dirname(file), 'cal.json');
const cal = fs.existsSync(calPath) ? JSON.parse(fs.readFileSync(calPath, 'utf8')) : {};
const rolesSpec = opt('roles') ? JSON.parse(fs.readFileSync(opt('roles'), 'utf8')) : (cal.roles || {});

const roleOf = makeRoleOf(rolesSpec);

const errors = [], warnings = [];
const E = (f, m) => errors.push(`[${f}] ${m}`), W = (f, m) => warnings.push(`[${f}] ${m}`);
const f2 = v => v.toFixed(2);

function loadCad(f) {
  for (const n of [`cad_${f}.json`, `cad2_${f}.json`]) {
    const p = path.join(cadDir, n);
    if (!fs.existsSync(p)) continue;
    const d = JSON.parse(fs.readFileSync(p, 'utf8'));
    let tx = (x, y) => [x, y];
    if (d.frame !== 'world' && d.texts?.[0]?.z === undefined) {
      const c = cal.floors?.[f];
      if (!c) { W(f, `${n} is in raw DXF frame and cal.json has no floors.${f}.{cx,cy}: cannot map it — skipped`); return null; }
      tx = (x, y) => [x - c.cx, -(y - c.cy)];
    }
    if (d.digest) {
      let cnt = 0, sum = 0;
      for (const L of Object.values(d.layers || {})) for (const sg of L.s || []) { cnt++; for (const v of sg) sum += Math.abs(v); }
      if (cnt !== d.digest.n || Math.abs(sum - d.digest.sum) > 0.01 + 1e-7 * Math.abs(sum))
        E(f, `${n} was edited after extraction (${cnt} segments now, extractor wrote ${d.digest.n}) — never delete or clip CAD ink to silence a check. Re-run extract_dxf_layers.py; to leave a neighbouring unit out, list it in cal.json "outside" with a reason`);
    } else W(f, `${n} has no extractor digest (older extractor) — re-run extract_dxf_layers.py so edits to the CAD JSON can be detected`);
    // cal.json "outside": [{box:[x0,z0,x1,z1], why}] — regions the user agreed are not part of this model (a neighbour's
    // unit, a detail drawing). Their ink is dropped from every check and each one is printed so it reaches the report.
    const outside = (cal.outside?.[f] || cal.outside || []).filter(o => Array.isArray(o?.box));
    for (const o of outside) W(f, `region x ${o.box[0]}…${o.box[2]}, z ${o.box[1]}…${o.box[3]} excluded by cal.json "outside" (${o.why || 'NO REASON GIVEN'}) — must be confirmed by the user at Step 1`);
    const inOut = sg => outside.some(({ box: [x0, z0, x1, z1] }) => Math.min(sg[0], sg[2]) >= x0 && Math.max(sg[0], sg[2]) <= x1 && Math.min(sg[1], sg[3]) >= z0 && Math.max(sg[1], sg[3]) <= z1);
    const by = {};
    for (const [name, L] of Object.entries(d.layers || {})) {
      const segs = (L.s || []).map(([a, b, c2, e]) => [...tx(a, b), ...tx(c2, e)]).filter(sg => !inOut(sg));
      for (const r of roleOf(name)) (by[r] = by[r] || []).push(...segs);
    }
    const arcs = (d.arcs || []).filter(a => roleOf(a.layer).includes('door'))
      .map(a => ({ c: tx(...a.c), r: a.r, p0: tx(...a.p0), p1: tx(...a.p1) }));
    const plants = [...(d.circles || []).filter(c => roleOf(c.layer).includes('plant')).map(c => tx(...c.c)),
      ...(d.inserts || []).filter(i => roleOf(i.layer).includes('plant')).map(i => { const q = i.corners.map(p => tx(...p)); return [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2]; })];
    // layers with real content that no role picked up: a non-standard name means that ink is invisible to every check
    const unmapped = Object.entries(d.layers || {}).filter(([name, L]) => !roleOf(name).length && !EXCLUDE.test(name) && (L.s || []).length >= 150)
      .map(([name, L]) => `${name} (${L.s.length})`);
    if (unmapped.length) W(f, `layers not mapped to any role: ${unmapped.join(', ')} — if they hold walls / furniture / doors, map them in cal.json "roles" (e.g. { "furniture": ["/动态库|YLD/"] }) or those checks run blind`);
    for (const r of ['wall', 'furniture']) if (!(by[r] || []).length) E(f, `no CAD layer mapped to role "${r}" — set cal.json "roles".${r}`);
    for (const name of Object.keys(d.layers || {})) { const r = roleOf(name); if (r.includes('wall') && r.includes('door')) W(f, `layer ${name} is mapped to both "wall" and "door": door ink then excuses invented walls — map only the layer(s) holding the door arcs / leaves as "door" (doors_from_cad.mjs screens arcs on every layer by itself)`); }
    if (Array.isArray(rolesSpec.window) && !rolesSpec.window.length) W(f, 'cal.json roles.window is empty: window checks run blind. If windows are drawn on the wall layer, say so in the report and check every window on the overlay');
    const all = Object.values(d.layers || {}).flatMap(L => (L.s || []).map(([a, b, c2, e]) => [...tx(a, b), ...tx(c2, e)]));
    return { by, arcs, plants, all, name: n, clip: d.frame === 'world' ? d.clip : null };
  }
  return null;
}

const floorKeys = Object.keys(data.floors || {}).filter(f => !opt('floor') || f === opt('floor'));
const GRADE = data.site?.gradeFloor || Object.keys(data.levels || {}).reduce((a, b) => Math.abs(data.levels[b].floor) < Math.abs(data.levels[a].floor) ? b : a, Object.keys(data.levels || {})[0]);
const CADS = {};
for (const f of Object.keys(data.floors || {})) CADS[f] = loadCad(f);
if (!Object.values(CADS).some(Boolean)) { console.error(`No CAD JSON found in ${cadDir} (expected cad_<F>.json). Run extract_dxf_layers.py first.`); process.exit(2); }

// --------------------------------------------------------------------------------------------------------------------
const loopsBox = loops => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const L of loops) for (const [x, z] of L) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); } return [x0, z0, x1, z1]; };
const obbLoop = ([, x, z, L, W, a]) => { const c = Math.cos(a), s = Math.sin(a), hl = L / 2, hw = W / 2; return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([u, v]) => [x + u * c - v * s, z + u * s + v * c]); };
const segsOfPoly = (P, closed = true) => { const o = []; for (let i = 0; i < P.length - (closed ? 0 : 1); i++) { const a = P[i], b = P[(i + 1) % P.length]; o.push([a[0], a[1], b[0], b[1]]); } return o; };
const lineOf = o => { const a = o.a || o.from || o.hinge, b = o.b || o.to || o.jamb || o.other; return a && b ? [a[0], a[1], b[0], b[1]] : null; };
function clusters(g, mask) {
  const c = g.components(mask, 1), bb = new Map();
  for (let k = 0; k < g.N; k++) { const id = c.lab[k]; if (!id) continue; const i = k % g.NX, j = (k / g.NX) | 0; let b = bb.get(id); if (!b) bb.set(id, b = [i, j, i, j, 0]); b[0] = Math.min(b[0], i); b[1] = Math.min(b[1], j); b[2] = Math.max(b[2], i); b[3] = Math.max(b[3], j); b[4]++; }
  return [...bb.values()].map(([i0, j0, i1, j1, n]) => ({ x0: g.X0 + i0 * g.G, z0: g.Z0 + j0 * g.G, x1: g.X0 + (i1 + 1) * g.G, z1: g.Z0 + (j1 + 1) * g.G, n, ext: Math.hypot(i1 - i0 + 1, j1 - j0 + 1) * g.G }));
}
const pip = (p, L) => { let c = false; for (let i = 0, j = L.length - 1; i < L.length; j = i++) { const [a, b] = L[i], [x, y] = L[j]; if ((b > p[1]) !== (y > p[1]) && p[0] < (x - a) * (p[1] - b) / (y - b) + a) c = !c; } return c; };
const loopNesting = W => W.map((L, i) => { const p = [(L[0][0] + L[1][0]) / 2, (L[0][1] + L[1][1]) / 2]; return W.reduce((n, M, j) => n + (j !== i && L.every(q => pip(q, M) || M.some(r => r[0] === q[0] && r[1] === q[1])) && pip(p, M) ? 1 : 0), 0); });
const count = m => { let n = 0; for (let k = 0; k < m.length; k++) n += m[k]; return n; };
const bstr = c => `x ${f2(c.x0)}…${f2(c.x1)}, z ${f2(c.z0)}…${f2(c.z1)}`;
const stats = {};

for (const f of floorKeys) {
  const F = data.floors[f], C = CADS[f];
  if (!C) { W(f, `no CAD JSON for this floor in ${cadDir} — floor not checked`); continue; }
  const [mx0, mz0, mx1, mz1] = loopsBox([...(F.slab || []), ...(F.walls || [])]);
  const g = makeGrid(mx0 - 3, mz0 - 3, mx1 + 3, mz1 + 3, 0.05);
  const inWin = s => [s[0], s[2]].some(x => x > g.X0 && x < g.X1) && [s[1], s[3]].some(z => z > g.Z0 && z < g.Z1);
  const cad = r => (C.by[r] || []).filter(inWin);
  const st = stats[f] = {};

  // ---------- walls ----------
  const cadWall = g.raster(cad('wall'));
  const openings = [...(F.windows || []), ...(F.doors || []), ...(F.headers || [])].map(lineOf).filter(Boolean)
    .concat((F.glass || []).filter(s => Array.isArray(s)).map(s => s.slice(0, 4)), (F.glassPartitions || []).map(s => s.slice(0, 4)));
  const rails = (F.rail || []).map(r => Array.isArray(r) ? r : r.p).filter(Boolean).flatMap(P => segsOfPoly(P, false));
  const modelWallFill = g.fillLoops([...(F.walls || []), ...(F.low || [])].map(L => L));
  // Wall loops may overlap (OR them) and may carry holes (a loop nested inside another one an odd number of times is a
  // hole, as grid.mjs emits and the renderer reads them): fill outers loop by loop, then cut the holes back out.
  const nestDepth = loopNesting(F.walls || []);
  const wallSolid = new Uint8Array(g.N);
  for (const L of [...(F.walls || []), ...(F.low || [])]) { const m = g.fillLoops([L]); for (let k = 0; k < g.N; k++) if (m[k]) modelWallFill[k] = 1; }
  (F.walls || []).forEach((L, i) => { if (nestDepth[i] % 2) return; const m = g.fillLoops([L]); for (let k = 0; k < g.N; k++) if (m[k]) wallSolid[k] = 1; });
  (F.walls || []).forEach((L, i) => { if (!(nestDepth[i] % 2)) return; const m = g.fillLoops([L]); for (let k = 0; k < g.N; k++) if (m[k]) { wallSolid[k] = 0; modelWallFill[k] = 0; } });
  for (const L of F.walls || []) for (const [a, b, c, d] of segsOfPoly(L)) for (let t = 0; t <= 1; t += 0.02) { const x = a + (c - a) * t, z = b + (d - b) * t, i = Math.floor((x - g.X0) / g.G), j = Math.floor((z - g.Z0) / g.G); if (i >= 0 && j >= 0 && i < g.NX && j < g.NZ) modelWallFill[j * g.NX + i] = 1; }
  if (f === GRADE || (data.levels?.[f]?.floor ?? 0) < -0.1) {
    for (const L of [...(data.site?.boundary || []), ...(data.site?.retaining || []).flatMap(r => r.loops || [])]) { const m = g.fillLoops([L]); for (let k = 0; k < g.N; k++) if (m[k]) modelWallFill[k] = 1; }
  }
  const modelNear = g.dilate(g.OR(g.OR(modelWallFill, g.raster(openings)), g.raster(rails)), 4);     // ±0.20 m
  const inOutside = (x, z) => (cal.outside?.[f] || cal.outside || []).some(o => Array.isArray(o?.box) &&
    x >= o.box[0] - 0.5 && x <= o.box[2] + 0.5 && z >= o.box[1] - 0.5 && z <= o.box[3] + 0.5);
  const missW = clusters(g, g.ANDNOT(cadWall, modelNear)).filter(c => c.ext >= 1.2 && !inOutside((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2));
  for (const c of missW.slice(0, 12)) E(f, `CAD wall line not modelled (${f2(c.ext)} m) at ${bstr(c)} — missing wall, missing opening, or clip box too small`);
  if (missW.length > 12) E(f, `… ${missW.length - 12} more unmodelled CAD wall stretches`);
  const cadNear = g.dilate(g.OR(cadWall, g.raster([...cad('window'), ...cad('door'), ...cad('stair')])), 5);   // ±0.25 m
  const invW = clusters(g, g.ANDNOT(g.erode(wallSolid, 1), cadNear)).filter(c => c.ext >= 1.0);
  for (const c of invW.slice(0, 12)) E(f, `model wall with no CAD wall line under it (${f2(c.ext)} m) at ${bstr(c)} — invented wall or wall copied from another storey`);
  // a wall is a band ≤ ~0.6 m thick; a solid mass means a room / fixture group whose ink shares the wall layer was
  // closed up by the raster morphology (sanitary ware, cabinets drawn in the wall colour)
  const fat = clusters(g, g.erode(wallSolid, 8)).filter(c => c.n * g.G * g.G >= 0.3);
  for (const c of fat.slice(0, 8)) E(f, `solid wall mass ${f2(c.x1 - c.x0 + 0.8)}×${f2(c.z1 - c.z0 + 0.8)} m around ${bstr(c)} — a room or fixture group was filled in as wall. Separate the fixture / cabinet ink from the wall layer (cal.json roles, plot_layers.py) instead of hollowing the blob`);
  st.wallLineCoverage = +(1 - count(g.ANDNOT(cadWall, modelNear)) / Math.max(1, count(cadWall))).toFixed(3);
  // The floor box (floors.json) is a hard clip: entities wholly outside it never reach the CAD JSON. Wall ink that
  // crosses or runs along its edge means the plan continues past the box — a room on that side was cut off silently.
  if (C.clip) {
    const [cx0, cz0, cx1, cz1] = C.clip, edge = { W: 0, E: 0, N: 0, S: 0 }, along = { W: 0, E: 0, N: 0, S: 0 };
    const side = (x, z, t) => x < cx0 + t ? 'W' : x > cx1 - t ? 'E' : z < cz0 + t ? 'N' : z > cz1 - t ? 'S' : null;
    const excused = inOutside;
    for (const sg of C.by.wall || []) {
      const L = Math.hypot(sg[2] - sg[0], sg[3] - sg[1]);
      // a wall running out of the box only counts when what lies beyond it is not a region the user agreed is out of scope
      const far = (cx1 - Math.min(sg[0], sg[2])) > (Math.min(sg[0], sg[2]) - cx0) ? [[sg[2], sg[3]]] : [];
      for (const [x, z] of [[sg[0], sg[1]], [sg[2], sg[3]]]) {
        const k = side(x, z, -0.02);
        if (k && excused(x, z)) continue;
        if (k) edge[k] += L;
      }
      void far;
      const a = side(sg[0], sg[1], 0.15), b = side(sg[2], sg[3], 0.15); if (a && a === b) along[a] += L;
    }
    for (const k of Object.keys(edge)) {
      if (edge[k] >= 0.5) E(f, `wall ink crosses the ${k} edge of the floor box (${f2(edge[k])} m of wall lines run out of it) — the plan continues past the box and whatever lies beyond was dropped. Enlarge the box in floors.json and re-extract; if that side is a neighbour, list it in cal.json "outside" with a reason`);
      else if (along[k] >= 1.0) W(f, `${f2(along[k])} m of wall ink runs within 15 cm of the ${k} edge of the floor box — check the box does not cut the plan`);
    }
  }

  // ---------- furniture ----------
  const ink = g.dilate(g.raster(cad('furniture')), 2);                                     // ±0.10 m
  const furn = F.furniture || [];
  const furnMask = new Uint8Array(g.N);
  const wallCore = g.erode(wallSolid, 1);
  let backed = 0, counted = 0; const fits = [];
  for (let i = 0; i < furn.length; i++) {
    const it = furn[i], [t, x, z, L, Wd] = it;
    if (typeof x !== 'number') continue;
    const m = g.fillLoops([obbLoop(it)]);
    const n = count(m); if (!n) continue;
    const isRug = /^(rug|roundRug)$/.test(t);
    // a rug covers only the ink of its own border — never the symbols lying on it, or one room-sized rug "covers" a room
    if (isRug) { const rim = g.dilate(g.raster(segsOfPoly(obbLoop(it))), 1); for (let k = 0; k < g.N; k++) if (rim[k]) furnMask[k] = 1; }
    else for (let k = 0; k < g.N; k++) if (m[k]) furnMask[k] = 1;
    let inWall = 0;
    for (let k = 0; k < g.N; k++) if (m[k]) inWall += wallCore[k];
    if (isRug) {
      if (inWall * g.G * g.G > 0.1) E(f, `furniture[${i}] ${t} at [${f2(x)}, ${f2(z)}] ${f2(L)}×${f2(Wd)} crosses walls (${f2(inWall * g.G * g.G)} m² of wall inside) — a rug lies inside one room; measure it from its own CAD outline`);
      continue;
    }
    // outline fit: share of the OBB outline lying within 10 cm of CAD furniture ink. A box measured from the CAD symbol
    // scores ≈ 1.0; a box guessed by eye lands partly off the symbol edges (typically 0.2–0.7)
    // sample the outline the renderer actually builds: an ellipse / circle for oval and round types, else the box
    let P = obbLoop(it);
    if (/^(ovalTub|round)/.test(t)) {
      const [, , , , , a0 = 0] = it, c0 = Math.cos(a0), s0 = Math.sin(a0), ra = /^round/.test(t) ? Math.min(L, Wd) / 2 : L / 2, rb = /^round/.test(t) ? ra : Wd / 2;
      P = Array.from({ length: 48 }, (_, k) => { const th = k / 48 * 2 * Math.PI, u = ra * Math.cos(th), v = rb * Math.sin(th); return [x + u * c0 - v * s0, z + u * s0 + v * c0]; });
    }
    let on = 0, tot = 0;
    for (let e = 0; e < P.length; e++) { const p = P[e], q = P[(e + 1) % P.length], mm = Math.max(2, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.05)); for (let k = 0; k < mm; k++) { tot++; on += g.at(ink, p[0] + (q[0] - p[0]) * k / mm, p[1] + (q[1] - p[1]) * k / mm); } }
    const fit = on / tot; fits.push(fit); counted++;
    if (fit >= 0.5) backed++;
    else W(f, `furniture[${i}] ${t} at [${f2(x)}, ${f2(z)}] ${f2(L)}×${f2(Wd)}: outline fit ${(fit * 100).toFixed(0)} % — box edges are not on the CAD symbol (re-measure it; fine only if the CAD draws it on another layer)`);
    if (inWall / n > 0.12 && !/^(rug|roundRug|tall)$/.test(t)) E(f, `furniture[${i}] ${t} at [${f2(x)}, ${f2(z)}] runs ${(inWall / n * 100).toFixed(0)} % into walls`);
  }
  st.furnitureBacked = `${backed}/${counted}`;
  // Edge fit alone is easy to satisfy in a dense plan (some line is always within 10 cm). Second test: the symbol must
  // END at the box — CAD furniture ink lying just outside a box (5–25 cm) and inside no other box means the box cuts
  // through its symbol (too small / shifted / one box spanning the gap between two symbols).
  {
    const rawInk = g.raster(cad('furniture')), anyBox = g.dilate(furnMask, 1);
    const cutting = [];
    for (let i = 0; i < furn.length; i++) {
      const it = furn[i], [t, x] = it;
      if (typeof x !== 'number' || /^(rug|roundRug)$/.test(t)) continue;
      const m = g.fillLoops([obbLoop(it)]), band = g.ANDNOT(g.dilate(m, 5), anyBox);
      let n = 0; for (let k = 0; k < g.N; k++) if (band[k] && rawInk[k]) n++;
      const len = n * g.G;
      if (len >= 1.0) cutting.push({ i, t, x, z: it[2], L: it[3], W: it[4], len });
    }
    st.furnitureCut = cutting.length;
    // Box angle vs its symbol: a symbol drawn square to the walls must not get a skewed box. OBBs fitted to ink that
    // includes X diagonals, door swings or a neighbour's corner come out a few–20° off — the box then sits crooked.
    const md = a => ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);                     // angle mod 90°
    const dA = (a, b) => { const d = Math.abs(md(a) - md(b)); return Math.min(d, Math.PI / 2 - d); };
    const hist = new Float64Array(90);
    for (const sg of cad('wall')) { const L = Math.hypot(sg[2] - sg[0], sg[3] - sg[1]); if (L > 0.3) hist[Math.floor(md(Math.atan2(sg[3] - sg[1], sg[2] - sg[0])) * 180 / Math.PI) % 90] += L; }
    const wallAx = hist.indexOf(Math.max(...hist)) * Math.PI / 180 + Math.PI / 360;
    const fsAll = cad('furniture').filter(sg => Math.hypot(sg[2] - sg[0], sg[3] - sg[1]) >= 0.12);
    const DEG = Math.PI / 180;
    for (let i = 0; i < furn.length; i++) {
      const it = furn[i], [t, x, z, L, Wd, a = 0] = it;
      if (typeof x !== 'number' || /^(round|ovalTub|rug)/.test(t) || Math.max(L, Wd) < 0.4) continue;
      const off = dA(a, wallAx); if (off < 1 * DEG) continue;                                 // square to the walls
      const c = Math.cos(a), sn = Math.sin(a); let onBox = 0, onWall = 0;
      for (const sg of fsAll) {
        const mx = (sg[0] + sg[2]) / 2 - x, mz = (sg[1] + sg[3]) / 2 - z;
        if (Math.abs(mx * c + mz * sn) > L / 2 + 0.05 || Math.abs(-mx * sn + mz * c) > Wd / 2 + 0.05) continue;
        const sl = Math.hypot(sg[2] - sg[0], sg[3] - sg[1]), sa = Math.atan2(sg[3] - sg[1], sg[2] - sg[0]);
        if (dA(sa, a) < 2 * DEG) onBox += sl; else if (dA(sa, wallAx) < 2 * DEG) onWall += sl;
      }
      if (onWall > 0.5 && onWall > 2 * onBox) E(f, `furniture[${i}] ${t} at [${f2(x)}, ${f2(z)}] is rotated ${(off / DEG).toFixed(1)}° off the walls, but its CAD symbol is drawn square to them (${f2(onWall)} m of its lines run with the walls, ${f2(onBox)} m with the box) — the box was fitted to diagonals / stray ink: set its angle to the wall axis and re-measure L×W from the symbol edges`);
    }
    cutting.sort((a, b) => b.len - a.len);
    for (const c of cutting.slice(0, 12)) W(f, `furniture[${c.i}] ${c.t} at [${f2(c.x)}, ${f2(c.z)}] ${f2(c.L)}×${f2(c.W)}: ${f2(c.len)} m of its CAD symbol lies just outside the box — box too small or shifted; re-measure it from the symbol's own outline`);
    if (cutting.length > 12) W(f, `… ${cutting.length - 12} more boxes cutting through their symbol`);
  }
  st.fit = fits.length ? fits.slice().sort((a, b) => a - b)[fits.length >> 1] : 1;
  if (counted >= 4 && (st.fit < 0.9 || backed / counted < 0.8)) E(f, `furniture outline fit: median ${(st.fit * 100).toFixed(1)} %, ${backed}/${counted} boxes on their CAD symbol (need median ≥ 90 % and ≥ 80 % of boxes) — coordinates are hand-guessed; measure centre, size and angle from the CAD symbols (furn.mjs pieces / block corners)`);
  // modelled curtains cover the curtain symbol drawn on furniture layers (only if placed on it, ±0.15 m)
  const curtainLines = (F.curtains || []).map(c => c.a && c.b ? [c.a[0], c.a[1], c.b[0], c.b[1]] : null).filter(Boolean);
  const furnNear = g.OR(g.dilate(furnMask, 3), g.dilate(g.raster(curtainLines), 3));
  const innerM = g.fillLoops(F.inner || []);
  const cadFurnRaw = g.AND(g.raster(cad('furniture')), g.dilate(innerM, 2));
  // CAD symbols = connected clusters of furniture ink (lines within 10 cm joined); a symbol is "missed" when < 30 % of
  // its ink lies within 15 cm of any model furniture box
  const sym = g.components(g.dilate(cadFurnRaw, 2), 1), tot = new Map(), cov = new Map(), bb = new Map();
  for (let k = 0; k < g.N; k++) {
    if (!cadFurnRaw[k]) continue; const id = sym.lab[k]; if (!id) continue;
    tot.set(id, (tot.get(id) || 0) + 1); if (furnNear[k]) cov.set(id, (cov.get(id) || 0) + 1);
    const i = k % g.NX, j = (k / g.NX) | 0; let b = bb.get(id); if (!b) bb.set(id, b = [i, j, i, j]);
    b[0] = Math.min(b[0], i); b[1] = Math.min(b[1], j); b[2] = Math.max(b[2], i); b[3] = Math.max(b[3], j);
  }
  let inkAll = 0, inkCov = 0; const missF = [];
  for (const [id, n] of tot) {
    const c = cov.get(id) || 0; inkAll += n; inkCov += c;
    const [i0, j0, i1, j1] = bb.get(id), w = (i1 - i0 + 1) * g.G, h = (j1 - j0 + 1) * g.G;
    if (c / n < 0.3 && w * h >= 0.35 && n > 30) missF.push({ x0: g.X0 + i0 * g.G, z0: g.Z0 + j0 * g.G, x1: g.X0 + (i1 + 1) * g.G, z1: g.Z0 + (j1 + 1) * g.G, A: w * h });
  }
  st.cadFurnitureCovered = +(inkCov / Math.max(1, inkAll)).toFixed(3);
  missF.sort((a, b) => b.A - a.A);
  for (const c of missF.slice(0, 8)) W(f, `CAD furniture/fixture symbol not modelled at ${bstr(c)} (${f2(c.x1 - c.x0)}×${f2(c.z1 - c.z0)} m) — missed item or room (a curtain symbol counts as covered only when curtains[] runs along it); ignore only if it is a person / plant / annotation block`);
  if (missF.length > 8) W(f, `… ${missF.length - 8} more unmodelled CAD furniture symbols`);
  // Uncovered PIECES: a symbol test alone passes a cabinet run whose ink touches a modelled bed or sofa (they merge
  // into one well-covered cluster). Cluster only the ink that no box covers, so a missed run of cabinets shows up.
  const uncov = g.ANDNOT(cadFurnRaw, furnNear), ul = g.components(g.dilate(uncov, 2), 1).lab, ub = new Map();
  for (let k = 0; k < g.N; k++) {
    if (!uncov[k] || !ul[k]) continue; const id = ul[k], i = k % g.NX, j = (k / g.NX) | 0; let b = ub.get(id);
    if (!b) ub.set(id, b = [i, j, i, j, 0]); b[0] = Math.min(b[0], i); b[1] = Math.min(b[1], j); b[2] = Math.max(b[2], i); b[3] = Math.max(b[3], j); b[4]++;
  }
  const already = c => missF.some(m => c.x0 >= m.x0 - 0.1 && c.x1 <= m.x1 + 0.1 && c.z0 >= m.z0 - 0.1 && c.z1 <= m.z1 + 0.1);
  const pieces = [...ub.values()].map(([i0, j0, i1, j1, n]) => ({ x0: g.X0 + i0 * g.G, z0: g.Z0 + j0 * g.G, x1: g.X0 + (i1 + 1) * g.G, z1: g.Z0 + (j1 + 1) * g.G, n }))
    .map(c => ({ ...c, A: (c.x1 - c.x0) * (c.z1 - c.z0), len: c.n * g.G })).filter(c => c.len >= 6 && c.A >= 0.35 && !already(c)).sort((a, b) => b.len - a.len);
  st.uncoveredPieces = pieces.length;
  for (const c of pieces.slice(0, 8)) W(f, `${f2(c.len)} m of CAD furniture ink at ${bstr(c)} (${f2(c.x1 - c.x0)}×${f2(c.z1 - c.z0)} m) is under no model box — a skipped cabinet run, counter, wardrobe or fixture? (fine only for a rug, plant, person or floor pattern; say which in the report)`);
  if (pieces.length > 8) W(f, `… ${pieces.length - 8} more uncovered CAD furniture pieces`);
  // X-marked boxes: two equal diagonals bisecting each other = the drafting symbol for a full-height cabinet cell.
  // Every one must sit under a model box (usually 'tall'); adjacent cells are reported as one run.
  const fsegs = cad('furniture').filter(s => { const dx = s[2] - s[0], dz = s[3] - s[1], L = Math.hypot(dx, dz); return L >= 0.3 && Math.abs(dx) > 0.05 && Math.abs(dz) > 0.05; });
  const byMid = new Map(), key = (x, z) => `${Math.round(x / 0.05)},${Math.round(z / 0.05)}`;
  for (const s of fsegs) { const k = key((s[0] + s[2]) / 2, (s[1] + s[3]) / 2); (byMid.get(k) || byMid.set(k, []).get(k)).push(s); }
  const xcells = [];
  for (const s of fsegs) {
    const mx = (s[0] + s[2]) / 2, mz = (s[1] + s[3]) / 2, L = Math.hypot(s[2] - s[0], s[3] - s[1]);
    const [ki, kj] = key(mx, mz).split(',').map(Number);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const t of byMid.get(`${ki + di},${kj + dj}`) || []) {
      if (t === s || t[0] + t[1] < s[0] + s[1]) continue;
      const tx = (t[0] + t[2]) / 2, tz = (t[1] + t[3]) / 2, Lt = Math.hypot(t[2] - t[0], t[3] - t[1]);
      if (Math.hypot(tx - mx, tz - mz) > 0.03 || Math.abs(Lt - L) > 0.03) continue;
      const cosA = Math.abs(((s[2] - s[0]) * (t[2] - t[0]) + (s[3] - s[1]) * (t[3] - t[1])) / (L * Lt)); if (cosA > 0.94) continue;
      const P = [[s[0], s[1]], [t[0], t[1]], [s[2], s[3]], [t[2], t[3]]], xs = P.map(p => p[0]), zs = P.map(p => p[1]);
      const n = P.reduce((a, p) => a + g.at(furnMask, p[0] * 0.75 + mx * 0.25, p[1] * 0.75 + mz * 0.25) + 0, 0) + g.at(furnMask, mx, mz);
      xcells.push({ x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs), covered: n >= 3 });
    }
  }
  // merge touching uncovered cells into runs (repeat until stable); skip slivers < 0.25 m (shaft / detail marks)
  let runs = xcells.filter(c => !c.covered && Math.min(c.x1 - c.x0, c.z1 - c.z0) >= 0.25).map(c => ({ ...c, n: 1 }));
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < runs.length && !merged; i++) for (let j = i + 1; j < runs.length && !merged; j++) {
      const r = runs[i], c = runs[j];
      if (c.x0 <= r.x1 + 0.1 && c.x1 >= r.x0 - 0.1 && c.z0 <= r.z1 + 0.1 && c.z1 >= r.z0 - 0.1) {
        r.x0 = Math.min(r.x0, c.x0); r.z0 = Math.min(r.z0, c.z0); r.x1 = Math.max(r.x1, c.x1); r.z1 = Math.max(r.z1, c.z1); r.n += c.n; runs.splice(j, 1); merged = true;
      }
    }
  }
  st.xCells = xcells.length; st.xCellsMissed = xcells.length - xcells.filter(c => c.covered).length;
  for (const r of runs) E(f, `${r.n} X-marked cabinet cell${r.n > 1 ? 's' : ''} at ${bstr(r)} (${f2(r.x1 - r.x0)}×${f2(r.z1 - r.z0)} m) not modelled — an X box is a full-height cabinet: add furniture 'tall' covering the run`);
  if (st.cadFurnitureCovered < 0.6 && inkAll > 200) E(f, `only ${(st.cadFurnitureCovered * 100).toFixed(0)} % of the CAD furniture ink is covered by model furniture — rooms or fixtures are missing`);

  // ---------- doors ----------
  for (const d of F.doors || []) {
    const id = d.id || '?';
    if ((d.kind === 'slide' || d.kind === 'pocket') && (d.from || d.a) && (d.to || d.b)) {
      const a = d.from || d.a, b = d.to || d.b, L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-3) continue;
      const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], dir = d.dir || u, n = d.leaves || d.panels || 2;
      const along = Math.abs(dir[0] * u[0] + dir[1] * u[1]) / Math.hypot(dir[0], dir[1]);
      if (!d.up && along < 0.98) E(f, `door ${id}: dir [${dir}] is not along its opening ${JSON.stringify(a)}→${JSON.stringify(b)} — leaves would slide through the wall`);
      if (n >= 2 && !d.up && d.travel !== undefined && d.travel > L * (n - 1) / n + 0.05) E(f, `door ${id}: travel ${d.travel} m > ${(L * (n - 1) / n).toFixed(2)} m stacking space of ${n} leaves in a ${f2(L)} m opening — leaves would leave the opening`);
    }
    if (d.kind === 'swing' && d.hinge && (d.jamb || d.width !== undefined)) {
      const w = d.jamb ? Math.hypot(d.jamb[0] - d.hinge[0], d.jamb[1] - d.hinge[1]) : d.width;
      const aC = d.jamb ? Math.atan2(d.jamb[1] - d.hinge[1], d.jamb[0] - d.hinge[0]) : d.angleClosed;
      const arc = C.arcs.find(A => Math.hypot(A.c[0] - d.hinge[0], A.c[1] - d.hinge[1]) < 0.15 && Math.abs(A.r - w) < 0.15);
      if (!arc) { W(f, `door ${id}: no CAD door arc with centre at hinge [${d.hinge}] and radius ≈ ${f2(w)} — hinge/leaf not read from the CAD swing`); continue; }
      const ang = p => Math.atan2(p[1] - d.hinge[1], p[0] - d.hinge[0]);
      const dA = (p, q) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q)));
      const rd = readArc(arc, cad('wall'));
      if (rd && dA(ang(rd.closed), aC) > 0.35) { E(f, `door ${id}: closed leaf points to [${f2(d.hinge[0] + Math.cos(aC) * w)}, ${f2(d.hinge[1] + Math.sin(aC) * w)}] but the CAD wall gap is at [${rd.closed.map(f2)}] — jamb = the arc end lying in the wall opening (use scripts/doors_from_cad.mjs)`); continue; }
      const openEnd = rd ? rd.open : (dA(ang(arc.p0), aC) < dA(ang(arc.p1), aC) ? arc.p1 : arc.p0);
      const aO = aC + (d.open ?? 95) * Math.PI / 180;
      if (dA(ang(openEnd), aO) > 0.6) E(f, `door ${id}: opens to the opposite side of its CAD arc — flip the sign of "open" (CAD open tip [${openEnd.map(f2)}])`);
    }
  }

  // ---------- stairs ----------
  const stairInk = cad('stair');
  const stairs = F.stairs || [];
  const nextIdx = Object.keys(data.levels || {}).sort((a, b) => data.levels[a].floor - data.levels[b].floor);
  const isTop = nextIdx.indexOf(f) === nextIdx.length - 1;
  if (stairInk.length > 30 && !stairs.length && !isTop) E(f, `CAD has ${stairInk.length} stair segments but floors.${f}.stairs is empty`);
  if (stairInk.length > 30) {
    const sm = g.dilate(g.raster([...stairInk, ...cad('wall')]), 3);   // tread edges are CAD tread lines or walls
    for (const s of stairs) {
      if (s.type !== 'treads') { W(f, `stair type '${s.type}' is a generic template — rebuild it as type 'treads' from the CAD tread lines (walk the 上/UP arrow from its tail, number every tread, winders included)`); continue; }
      const seen = new Set();
      for (const { i, poly } of s.steps || []) {
        seen.add(i);
        let n = 0, h = 0;
        for (const [a, b, c, e] of segsOfPoly(poly)) { const mm = Math.max(2, Math.ceil(Math.hypot(c - a, e - b) / 0.05)); for (let k = 0; k < mm; k++) { n++; h += g.at(sm, a + (c - a) * k / mm, b + (e - b) * k / mm); } }
        if (n && h / n < 0.6) E(f, `stair step ${i} at ${JSON.stringify(poly[0])}: only ${(h / n * 100).toFixed(0)} % of its edges lie on CAD tread / wall lines — not traced from the drawing`);
      }
      for (let i = 1; i < (s.n || 0); i++) if (!seen.has(i)) E(f, `stair: step ${i} of ${s.n} missing (steps must be numbered 1…n−1 along the walking line, top step = the floor above)`);
      for (const line of s.rails || []) for (const [, , h] of line) if (h < 0 || h > s.n) E(f, `stair rail height ${h} outside 0…${s.n} steps`);
      if (s.cut === undefined) W(f, 'treads stair has no "cut": the plan-cut view cannot hide the flight above the cut plane like the CAD (上 arrow end)');
    }
  }

  // ---------- glazing ----------
  // window glass drawn INSIDE a band the model built as solid wall (≥ 10 cm from its faces, no model opening near):
  // a window / balcony glazing run was walled up
  const deepWall = g.erode(wallSolid, 2), openNear = g.dilate(g.raster(openings), 5);
  const winIn = g.ANDNOT(g.AND(g.raster(cad('window').filter(s => Math.hypot(s[2] - s[0], s[3] - s[1]) >= 0.3)), deepWall), openNear);
  const walledWin = clusters(g, winIn).filter(c => c.ext >= 0.8);
  for (const c of walledWin.slice(0, 8)) E(f, `CAD window line (${f2(c.ext)} m) at ${bstr(c)} runs inside a solid model wall — that stretch is glazing (window, balcony / bay glass): add windows[] (sill/top) or glass there instead of wall`);
  const winInk = cad('window').length;
  if (winInk > 40 && !(F.windows || []).length && (F.glass || []).length) W(f, `${winInk} CAD window segments but every opening is full-height glass (windows: []) — give real windows a sill/top`);

  // ---------- floor planting ----------
  for (const t of F.trees || []) {
    const [x, z] = Array.isArray(t) ? t : [t.x, t.z];
    const near = C.plants.some(([px, pz]) => Math.hypot(px - x, pz - z) < 0.8) || (C.by.plant || []).some(s => Math.hypot((s[0] + s[2]) / 2 - x, (s[1] + s[3]) / 2 - z) < 0.8);
    if (!near) E(f, `tree at [${f2(x)}, ${f2(z)}] has no CAD planting symbol within 0.8 m (invented planting)`);
  }
}

// ---------- site (grade-floor CAD) ----------
const S = data.site || {}, CG = CADS[GRADE];
if (CG && (!opt('floor') || opt('floor') === GRADE)) {
  const segs = [];
  for (const k of ['lawn', 'boundary', 'pools', 'paving', 'terrace', 'deck']) for (const L of S[k] || []) segs.push(...segsOfPoly(Array.isArray(L[0]) ? L : L.p || L));
  const all = [...segs.flat()];
  if (all.length) {
    const xs = [], zs = []; for (const s of segs) { xs.push(s[0], s[2]); zs.push(s[1], s[3]); }
    const g = makeGrid(Math.min(...xs) - 2, Math.min(...zs) - 2, Math.max(...xs) + 2, Math.max(...zs) + 2, 0.05);
    const near = g.dilate(g.raster(CG.all.filter(s => s[0] > g.X0 - 5 && s[0] < g.X1 + 5 && s[1] > g.Z0 - 5 && s[1] < g.Z1 + 5)), 6);   // ±0.30 m
    const frac = L => { const P = Array.isArray(L[0]) ? L : L.p || L; let n = 0, h = 0; for (const [a, b, c, d] of segsOfPoly(P)) { const len = Math.hypot(c - a, d - b), m = Math.max(1, Math.ceil(len / 0.05)); for (let i = 0; i <= m; i++) { n++; h += g.at(near, a + (c - a) * i / m, b + (d - b) * i / m); } } return h / Math.max(1, n); };
    for (const [k, hard] of [['lawn', 1], ['boundary', 1], ['pools', 1], ['paving', 0], ['terrace', 0], ['deck', 0]]) {
      (S[k] || []).forEach((L, i) => {
        const r = frac(L);
        if (r < 0.55) (hard ? E : W)('site', `${k}[${i}]: only ${(r * 100).toFixed(0)} % of its outline follows CAD lines on ${GRADE} — ${hard ? 'invented outdoor element (or drawn on another storey: a sunken court belongs to its basement level + site.groundHoles)' : 'check against the drawing'}`);
      });
    }
  }
  const plantsAll = Object.values(CADS).filter(Boolean).flatMap(c => [...c.plants, ...(c.by.plant || []).map(s => [(s[0] + s[2]) / 2, (s[1] + s[3]) / 2])]);
  for (const t of [...(S.trees || []), ...(S.shrubs || [])]) {
    const [x, z] = Array.isArray(t) ? t : [t.x, t.z];
    if (!plantsAll.some(([px, pz]) => Math.hypot(px - x, pz - z) < 0.8)) E('site', `tree/shrub at [${f2(x)}, ${f2(z)}] has no CAD planting symbol within 0.8 m (invented planting — applies to villas too)`);
  }
}

console.log(`=== cad_check.mjs: ${file} (CAD: ${cadDir}) ===`);
for (const [f, s] of Object.entries(stats)) console.log(`  ${f.padEnd(4)} wall-line coverage ${(s.wallLineCoverage * 100).toFixed(0)} % · furniture outline fit median ${((s.fit ?? 1) * 100).toFixed(1)} %, ${s.furnitureBacked} on symbol, ${s.furnitureCut ?? 0} cutting their symbol · CAD furniture covered ${(s.cadFurnitureCovered * 100).toFixed(0)} %`);
console.log(`Errors   : ${errors.length}`);
console.log(`Warnings : ${warnings.length}`);
for (const e of errors) console.log(`  [ERROR] ${e}`);
for (const w of warnings) console.log(`  [WARN]  ${w}`);
process.exit(errors.length ? 1 : 0);
