#!/usr/bin/env node
// Hard-Gate Validator for data/white.json.
// Enforces:
//   1. Schema & field consistency (meta.typology, levels, floors, furniture vs legacy furn)
//   2. Typology Anti-Hallucination Gate: flat (apartment / slab-building flat) must NEVER invent
//      villa perimeter walls, wrap-around lawns, boulders, or out-of-CAD gardens!
//   3. Spatial sanity: furniture inside floor.inner or declared terrace/deck; curtains backed by real glazing;
//      doors matched by headers; zero degenerate loops; multi-storey vertical continuity.
//
// Usage: node scripts/validate_white.mjs <path/to/data/white.json>
import fs from 'fs';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/validate_white.mjs <data/white.json>');
  process.exit(2);
}

const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const errors = [];
const warnings = [];
const err = msg => errors.push(msg);
const warn = msg => warnings.push(msg);

const area = L => L.reduce((s, p, i) => { const q = L[(i + 1) % L.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
function pip(L, x, z) {
  let c = false;
  for (let a = 0, b = L.length - 1; a < L.length; b = a++) {
    const [xa, za] = L[a], [xb, zb] = L[b];
    if ((za > z) !== (zb > z) && x < (xb - xa) * (z - za) / (zb - za) + xa) c = !c;
  }
  return c;
}
const inLoops = (loops, x, z) => (loops || []).reduce((c, L) => pip(L, x, z) ? !c : c, false);
function distPtSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  if (l2 < 1e-9) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
function segMid(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }

// 1. Meta & typology gate
const TYPOLOGIES = new Set(['flat', 'duplex', 'villa']);
const typology = data.meta?.typology;
if (!typology || !TYPOLOGIES.has(typology)) {
  err(`meta.typology is required and must be one of "flat" | "duplex" | "villa" (got ${JSON.stringify(typology)}).`);
}
if (!data.levels || !Object.keys(data.levels).length) err('levels object is missing or empty.');
if (!data.floors || !Object.keys(data.floors).length) err('floors object is missing or empty.');

const floorKeys = Object.keys(data.floors || {});
if (typology === 'flat' && floorKeys.length > 1) {
  warn(`meta.typology is "flat" but ${floorKeys.length} floors are defined (${floorKeys.join(', ')}); consider "duplex" or "villa".`);
}

// 2. Typology anti-hallucination gate for flat (slab-building / high-rise apartment)
const S = data.site || null;
const flatOutdoorLoops = [];
if (S) {
  for (const L of S.terrace || []) flatOutdoorLoops.push(L);
  for (const L of S.deck || []) flatOutdoorLoops.push(L);
  for (const L of S.paving || []) flatOutdoorLoops.push(L);
}
if (typology === 'flat' && S) {
  if (S.boundary && S.boundary.length) {
    err('TYPOLOGY VIOLATION (flat): site.boundary (villa perimeter wall) is forbidden for slab-building / apartment flats.');
  }
  if (S.lawn && S.lawn.length) {
    err('TYPOLOGY VIOLATION (flat): site.lawn (villa wrap-around lawn) is forbidden for slab-building / apartment flats. Use site.terrace / site.planters only for CAD-drawn balconies or ground-floor terrace strips.');
  }
  if (S.boulders && S.boulders.length) {
    err('TYPOLOGY VIOLATION (flat): site.boulders is forbidden unless explicitly a villa garden.');
  }
  if (S.pit) {
    err('TYPOLOGY VIOLATION (flat): site.pit (excavated villa basement pit) is forbidden for flats.');
  }
  // Any trees/planters/pools declared on a flat must be backed by a CAD-drawn terrace/deck/planter zone
  if (S.trees && S.trees.length) {
    if (!flatOutdoorLoops.length && !(S.planters && S.planters.length)) {
      err(`TYPOLOGY VIOLATION (flat): ${S.trees.length} site.trees declared with no CAD-drawn terrace/deck/planter bounds.`);
    } else {
      const allowed = [...flatOutdoorLoops, ...(S.planters || []).map(([x0, z0, x1, z1]) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]])];
      for (const t of S.trees) {
        const [tx, tz] = Array.isArray(t) ? t : [t.x, t.z];
        const inside = inLoops(allowed, tx, tz);
        // allow within 0.35m of terrace edge
        let nearEdge = inside;
        if (!nearEdge) {
          for (const L of allowed) {
            for (let i = 0; i < L.length; i++) {
              const a = L[i], b = L[(i + 1) % L.length];
              if (distPtSeg(tx, tz, a[0], a[1], b[0], b[1]) <= 0.35) { nearEdge = true; break; }
            }
          }
        }
        if (!nearEdge) {
          err(`TYPOLOGY VIOLATION (flat): tree at [${tx}, ${tz}] sits outside any CAD-drawn terrace/planter zone (hallucinated garden!).`);
        }
      }
      if (S.trees.length > 5 && !S.allowLargeGarden) {
        warn(`flat declares ${S.trees.length} outdoor trees — verify every single tree exists on the CAD drawing.`);
      }
    }
  }
}

// 3. Per-floor geometry, furniture containment, glazing/curtain alignment, and header checks
const sortedLevels = floorKeys
  .filter(k => data.levels?.[k])
  .map(k => ({ k, ...data.levels[k] }))
  .sort((a, b) => a.floor - b.floor);

for (let i = 0; i + 1 < sortedLevels.length; i++) {
  const lo = sortedLevels[i], hi = sortedLevels[i + 1];
  if (hi.slab0 !== undefined && lo.ceil !== undefined && Math.abs(hi.slab0 - lo.ceil) > 0.05) {
    warn(`Vertical stacking seam: ${lo.k}.ceil=${lo.ceil} vs ${hi.k}.slab0=${hi.slab0} (diff ${(hi.slab0 - lo.ceil).toFixed(3)} m).`);
  }
}

for (const f of floorKeys) {
  const F = data.floors[f];
  const L = data.levels?.[f];
  if (!L) { err(`Floor "${f}" missing entry in levels.`); continue; }
  if (typeof L.floor !== 'number' || typeof L.ceil !== 'number' || L.ceil <= L.floor) {
    err(`Floor "${f}" invalid levels (floor=${L.floor}, ceil=${L.ceil}).`);
  }
  if (F.furn && !F.furniture) {
    err(`Floor "${f}" uses deprecated key "furn" instead of "furniture" (viewer build.js/nightlight.js reads "furniture").`);
  }
  for (const key of ['slab', 'inner', 'walls']) {
    const loops = F[key];
    if (!Array.isArray(loops) || !loops.length) {
      err(`Floor "${f}" missing required polygon array "${key}".`);
      continue;
    }
    loops.forEach((loop, idx) => {
      if (!Array.isArray(loop) || loop.length < 3 || Math.abs(area(loop)) < 0.002) {
        err(`Floor "${f}".${key}[${idx}] is degenerate (<3 vertices or area < 0.002 m²).`);
      }
    });
  }

  // Gather all glazing segments (glass + windows)
  const glazeSegs = [];
  for (const g of F.glass || []) {
    if (Array.isArray(g) && g.length >= 4) glazeSegs.push([g[0], g[1], g[2], g[3]]);
    else if (g && g.a && g.b) glazeSegs.push([g.a[0], g.a[1], g.b[0], g.b[1]]);
  }
  for (const w of F.windows || []) {
    if (w && w.a && w.b) glazeSegs.push([w.a[0], w.a[1], w.b[0], w.b[1]]);
  }
  for (const d of F.doors || []) {
    if (d.mat === 'glass' && d.from && d.to) glazeSegs.push([d.from[0], d.from[1], d.to[0], d.to[1]]);
    if (d.kind === 'slide' && d.a && d.b) glazeSegs.push([d.a[0], d.a[1], d.b[0], d.b[1]]);
  }

  // Check curtains correspond to real glazing within 0.55 m
  for (const c of F.curtains || []) {
    if (!c.a || !c.b) { err(`Floor "${f}" curtain "${c.id || '?'}" missing a/b endpoints.`); continue; }
    const [mx, mz] = segMid(c.a, c.b);
    let minD = Infinity;
    for (const [ax, az, bx, bz] of glazeSegs) {
      minD = Math.min(minD, distPtSeg(mx, mz, ax, az, bx, bz));
    }
    if (minD > 0.55) {
      err(`Floor "${f}" curtain "${c.id || '?'}" midpoint [${mx.toFixed(2)}, ${mz.toFixed(2)}] is ${minD.toFixed(2)} m from any glass/window (fake wall curtain or misplaced outside!).`);
    }
    // Check curtain sits inside floor.inner (not hanging outside exterior facade!)
    const inPad = inLoops(F.inner, mx, mz) || inLoops(F.slab, mx, mz);
    if (!inPad) {
      err(`Floor "${f}" curtain "${c.id || '?'}" midpoint [${mx.toFixed(2)}, ${mz.toFixed(2)}] lies OUTSIDE floor.inner/slab (exterior floating curtain!).`);
    }
  }

  // Check furniture containment (must sit inside floor.inner OR slab OR declared outdoor terrace/deck)
  const outdoorLoops = [...flatOutdoorLoops, ...(F.terrace || [])];
  const furnList = F.furniture || [];
  let outsideCount = 0;
  for (let i = 0; i < furnList.length; i++) {
    const item = furnList[i];
    const [type, x, z, len, wid] = item;
    if (typeof x !== 'number' || typeof z !== 'number') {
      err(`Floor "${f}".furniture[${i}] has invalid coordinates.`);
      continue;
    }
    const okIn = inLoops(F.inner, x, z) || inLoops(F.slab, x, z) || inLoops(outdoorLoops, x, z);
    if (!okIn) {
      outsideCount++;
      err(`Floor "${f}".furniture[${i}] (${type} at [${x}, ${z}], ${len}x${wid}m) center lies OUTSIDE floor.inner, slab, and declared terrace (wall-clipping or unaligned coordinates!).`);
    }
  }
  if (!furnList.length) warn(`Floor "${f}" has 0 furniture items.`);

  // Check doors have headers unless full-height
  const doors = F.doors || [];
  const headers = F.headers || [];
  const floorH = L.ceil - L.floor;
  for (const d of doors) {
    const dh = d.h ?? 2.2;
    if (dh < floorH - 0.12) {
      let dm = null;
      if (d.hinge && d.other) dm = segMid(d.hinge, d.other);
      else if (d.hinge && d.jamb) dm = segMid(d.hinge, d.jamb);
      else if (d.from && d.to) dm = segMid(d.from, d.to);
      else if (d.a && d.b) dm = segMid(d.a, d.b);
      else if (d.hinge && typeof d.width === 'number' && typeof d.angleClosed === 'number') {
        dm = [d.hinge[0] + Math.cos(d.angleClosed) * d.width / 2, d.hinge[1] + Math.sin(d.angleClosed) * d.width / 2];
      }
      if (dm) {
        const hasHeader = headers.some(h => {
          if (!h.a || !h.b) return false;
          const hm = segMid(h.a, h.b);
          return Math.hypot(hm[0] - dm[0], hm[1] - dm[1]) < 0.8;
        });
        if (!hasHeader) {
          warn(`Floor "${f}" door "${d.id || '?'}" (h=${dh}m < floorH=${floorH.toFixed(2)}m) has no matching lintel in floor.headers.`);
        }
      }
    }
  }
}

console.log(`=== validate_white.mjs: ${file} ===`);
console.log(`Typology : ${typology || 'MISSING'}`);
console.log(`Floors   : ${floorKeys.join(', ')}`);
console.log(`Errors   : ${errors.length}`);
console.log(`Warnings : ${warnings.length}`);
for (const e of errors) console.log(`  [ERROR] ${e}`);
for (const w of warnings) console.log(`  [WARN]  ${w}`);
process.exit(errors.length ? 1 : 0);
