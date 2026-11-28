// 某住宅项目 · Step 5 hard zero-clipping for vegetation. Every wall, glass line, slab edge and boundary wall that a
// plant could reach becomes a plan segment with a height band and a clearance. Trees are clamped radially from their
// trunk axis (a leaf / limb never gets past the first obstacle between it and its own trunk, so a thin wall or a glass
// pane can't be pierced from either side); shrubs and moss cushions are pushed out along the nearest obstacle normal.
//   site  : 1F–3F + roof footprints (house envelope, 0.25 m), 2.20 m courtyard walls + gate piers (0.12 m inside),
//           sunken-garden void edge, lightwell rims
//   floor : that floor's walls / glazing / glass balustrades / parapets (0.15 m) + the roof plate above it
export class Clearance {
  constructor() { this.segs = []; this.fence = null; }
  seg(a, b, y0, y1, c, tag = '') { if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-3) this.segs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], y0, y1, c, tag }); }
  loops(list, y0, y1, c, tag) { for (const L of list || []) for (let i = 0; i < L.length; i++) this.seg(L[i], L[(i + 1) % L.length], y0, y1, c, tag); }
  rect([x0, z0, x1, z1], y0, y1, c, tag) { this.loops([[[x0, z0], [x1, z0], [x1, z1], [x0, z1]]], y0, y1, c, tag); }
  // keep a plan point (plus radius) inside the courtyard: radial clamp about an interior point against the fence segments
  // only (courtyard walls), so a cushion / trunk pushed off a wall can never end up on its far side
  keepInside(x, z, rad = 0) {
    if (!this.fence) return [x, z];
    const [ox, oz] = this.fence.o, vx = x - ox, vz = z - oz, r = Math.hypot(vx, vz); if (r < 1e-6) return [x, z];
    let best = Infinity;
    for (const s of this.fence.segs) {
      const ex = s.bx - s.ax, ez = s.bz - s.az, dx = vx / r, dz = vz / r, den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue;
      const wx = s.ax - ox, wz = s.az - oz, t = (wx * ez - wz * ex) / den, u = (wx * dz - wz * dx) / den;
      if (t > 0 && u >= 0 && u <= 1) best = Math.min(best, t - s.c / Math.max(0.25, Math.abs(den) / Math.hypot(ex, ez)));
    }
    const lim = best - rad; if (r <= lim) return [x, z];
    return [ox + vx / r * Math.max(0, lim), oz + vz / r * Math.max(0, lim)];
  }
  // the segments that matter around a plan point (radius R) — keeps the per-leaf tests cheap
  near(x, z, R) {
    const out = new Clearance(); out.fence = this.fence;
    for (const s of this.segs) {
      const minx = Math.min(s.ax, s.bx) - R, maxx = Math.max(s.ax, s.bx) + R, minz = Math.min(s.az, s.bz) - R, maxz = Math.max(s.az, s.bz) + R;
      if (x >= minx && x <= maxx && z >= minz && z <= maxz) out.segs.push(s);
    }
    return out;
  }
  // distance along the plan ray o + t·d (|d| = 1) to the first obstacle active in [y − hy, y + hy], minus its clearance
  free(ox, oz, dx, dz, y, hy = 0) {
    let best = Infinity;
    for (const s of this.segs) {
      if (s.y1 < y - hy || s.y0 > y + hy) continue;
      const ex = s.bx - s.ax, ez = s.bz - s.az, den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const wx = s.ax - ox, wz = s.az - oz, t = (wx * ez - wz * ex) / den, u = (wx * dz - wz * dx) / den;
      if (t < 0 || u < -0.002 || u > 1.002) continue;
      // clearance measured perpendicular to the obstacle, converted to a distance along the ray
      const L = Math.hypot(ex, ez), sin = Math.abs(den) / L;
      const tc = t - s.c / Math.max(0.25, sin);
      if (tc < best) best = tc;
    }
    // also respect obstacles running nearly parallel close beside the ray end (end-point distance check below)
    return best;
  }
  // radial clamp of a point (px, py, pz) about the axis (ox, oz): its plan offset is shortened so the point plus `margin`
  // stays inside the free distance. Returns [x, z, k] with k = kept fraction (1 = untouched).
  clamp(ox, oz, px, py, pz, margin = 0, hy = 0) {
    const vx = px - ox, vz = pz - oz, r = Math.hypot(vx, vz);
    if (r < 1e-6) return [px, pz, 1];
    const dx = vx / r, dz = vz / r, f = this.free(ox, oz, dx, dz, py, hy) - margin;
    if (r <= f) {
      const q = this.pushOut(px, pz, py, margin, hy);                // side-on walls (parallel to the ray) by distance
      return q ? [q[0], q[1], 1] : [px, pz, 1];
    }
    const rr = Math.max(0, f);
    return [ox + dx * rr, oz + dz * rr, rr / r];
  }
  // nearest-obstacle push: if (x, z) is closer than radius + clearance to an active segment, move it straight away
  pushOut(x, z, y, radius = 0, hy = 0, iters = 4) {
    let moved = false;
    for (let it = 0; it < iters; it++) {
      let hit = false;
      for (const s of this.segs) {
        if (s.y1 < y - hy || s.y0 > y + hy) continue;
        const ex = s.bx - s.ax, ez = s.bz - s.az, L2 = ex * ex + ez * ez;
        const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / L2));
        const cx = s.ax + ex * t, cz = s.az + ez * t, dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz), need = radius + s.c;
        if (d >= need - 1e-4) continue;
        let nx, nz;
        if (d > 1e-5) { nx = dx / d; nz = dz / d; } else { const Ln = Math.sqrt(L2); nx = -ez / Ln; nz = ex / Ln; }
        x = cx + nx * need; z = cz + nz * need; hit = moved = true;
      }
      if (!hit) break;
    }
    return moved ? [x, z] : null;
  }
  // smallest plan distance to an active obstacle face (clearance excluded) — for audits
  dist(x, z, y, hy = 0) {
    let best = Infinity;
    for (const s of this.segs) {
      if (s.y1 < y - hy || s.y0 > y + hy) continue;
      const ex = s.bx - s.ax, ez = s.bz - s.az, L2 = ex * ex + ez * ez, t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / L2));
      best = Math.min(best, Math.hypot(x - s.ax - ex * t, z - s.az - ez * t) - s.c);
    }
    return best;
  }
}

const slabLoops = F => [...(F.slab || []), ...(F.slabLive || [])];
export function siteClearance(data) {
  const C = new Clearance(), L = data.levels, GR = L['1F'].ground, S = data.site;
  const HOUSE = 0.25;
  // house envelope: each storey's slab outline as a solid volume, roofs + parapets on top
  C.loops(slabLoops(data.floors['1F']), GR - 0.6, L['1F'].ceil + 0.05, HOUSE, 'house');
  C.loops(slabLoops(data.floors['2F']), L['2F'].slab0 - 0.05, L['2F'].ceil + 0.05, HOUSE, 'house');
  C.loops(slabLoops(data.floors['3F']), L['3F'].slab0 - 0.05, L['3F'].ceil + 0.05, HOUSE, 'house');
  for (const f of ['1F', '2F', '3F']) { const R = data.floors[f].roof; if (R) C.loops(R.slab, R.y[0] - 0.05, R.y[1] + R.up + 0.05, HOUSE, 'house'); }
  const P = data.floors['1F'].porch; if (P) C.rect(P, GR - 0.6, L['1F'].ceil + 0.5, HOUSE, 'house');
  // courtyard walls (2.20 m) and gate piers: leaves stay 12 cm clear of their faces up to just over the coping
  const wallTop = GR + (S.wallH || 2.2) + 0.25;
  C.loops(S.boundary, GR - 0.6, wallTop, 0.12, 'boundary');
  C.fence = { o: [-3.5, 6.0], segs: C.segs.filter(s => s.tag === 'boundary') };
  // sunken-garden void edge (parapet cap) and lightwell rims: no cushion hangs over them
  C.loops([S.void], GR - 6, GR + (S.voidCap || 0.3) + 0.4, 0.12, 'void');
  for (const lw of S.lightwells || []) C.rect(lw.r, GR - 6, GR + 0.35, 0.08, 'lightwell');
  return C;
}
export function floorClearance(data, f) {
  const C = new Clearance(), F = data.floors[f], Lv = data.levels[f], y0 = Math.min(Lv.floor, Lv.low ?? Lv.floor) - 0.2, yc = Lv.ceil;
  C.loops([...(F.walls || []), ...(F.wallsLow || [])], y0, yc + 0.6, 0.15, 'wall');
  for (const [a, b, c, d] of F.glass || []) C.seg([a, b], [c, d], y0, yc + 0.05, 0.15, 'glass');
  for (const r of F.rail || []) for (let i = 1; i < r.p.length; i++) C.seg(r.p[i - 1], r.p[i], r.y - 0.2, r.y + 1.2, 0.12, 'rail');   // every run of a polyline rail
  C.loops(F.parapet || [], y0, Lv.floor + 1.2, 0.12, 'parapet');
  if (F.roof) C.loops(F.roof.slab, F.roof.y[0] - 0.05, F.roof.y[1] + F.roof.up + 0.05, 0.15, 'roof');
  if (F.garden) C.loops([F.garden.loop], y0, data.levels['1F'].ground + 0.3, 0.12, 'garden');
  return C;
}
