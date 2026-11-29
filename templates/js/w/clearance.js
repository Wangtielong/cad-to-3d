// Hard zero-clipping clearance solver for vegetation against architecture (flat / duplex / villa).
// Every wall, glass line, slab edge and boundary wall becomes a plan segment with a height band and clearance.
// Trees are clamped radially from their trunk axis; shrubs and moss cushions are pushed out along nearest normal.
export class Clearance {
  constructor() { this.segs = []; this.fence = null; }
  seg(a, b, y0, y1, c, tag = '') {
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-3) {
      this.segs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], y0, y1, c, tag });
    }
  }
  loops(list, y0, y1, c, tag) {
    for (const L of list || []) {
      for (let i = 0; i < L.length; i++) this.seg(L[i], L[(i + 1) % L.length], y0, y1, c, tag);
    }
  }
  rect([x0, z0, x1, z1], y0, y1, c, tag) {
    this.loops([[[x0, z0], [x1, z0], [x1, z1], [x0, z1]]], y0, y1, c, tag);
  }
  keepInside(x, z, rad = 0) {
    if (!this.fence || !this.fence.segs.length) return [x, z];
    const [ox, oz] = this.fence.o, vx = x - ox, vz = z - oz, r = Math.hypot(vx, vz);
    if (r < 1e-6) return [x, z];
    let best = Infinity;
    for (const s of this.fence.segs) {
      const ex = s.bx - s.ax, ez = s.bz - s.az, dx = vx / r, dz = vz / r, den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const wx = s.ax - ox, wz = s.az - oz, t = (wx * ez - wz * ex) / den, u = (wx * dz - wz * dx) / den;
      if (t > 0 && u >= 0 && u <= 1) best = Math.min(best, t - s.c / Math.max(0.25, Math.abs(den) / Math.hypot(ex, ez)));
    }
    const lim = best - rad;
    if (r <= lim) return [x, z];
    return [ox + vx / r * Math.max(0, lim), oz + vz / r * Math.max(0, lim)];
  }
  near(x, z, R) {
    const out = new Clearance(); out.fence = this.fence;
    for (const s of this.segs) {
      const minx = Math.min(s.ax, s.bx) - R, maxx = Math.max(s.ax, s.bx) + R;
      const minz = Math.min(s.az, s.bz) - R, maxz = Math.max(s.az, s.bz) + R;
      if (x >= minx && x <= maxx && z >= minz && z <= maxz) out.segs.push(s);
    }
    return out;
  }
  free(ox, oz, dx, dz, y, hy = 0) {
    let best = Infinity;
    for (const s of this.segs) {
      if (s.y1 < y - hy || s.y0 > y + hy) continue;
      const ex = s.bx - s.ax, ez = s.bz - s.az, den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const wx = s.ax - ox, wz = s.az - oz, t = (wx * ez - wz * ex) / den, u = (wx * dz - wz * dx) / den;
      if (t < 0 || u < -0.002 || u > 1.002) continue;
      const L = Math.hypot(ex, ez), sin = Math.abs(den) / L;
      const tc = t - s.c / Math.max(0.25, sin);
      if (tc < best) best = tc;
    }
    return best;
  }
  clamp(ox, oz, px, py, pz, margin = 0, hy = 0) {
    const vx = px - ox, vz = pz - oz, r = Math.hypot(vx, vz);
    if (r < 1e-6) return [px, pz, 1];
    const dx = vx / r, dz = vz / r, f = this.free(ox, oz, dx, dz, py, hy) - margin;
    if (r <= f) {
      const q = this.pushOut(px, pz, py, margin, hy);
      return q ? [q[0], q[1], 1] : [px, pz, 1];
    }
    const rr = Math.max(0, f);
    return [ox + dx * rr, oz + dz * rr, rr / r];
  }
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
  dist(x, z, y, hy = 0) {
    let best = Infinity;
    for (const s of this.segs) {
      if (s.y1 < y - hy || s.y0 > y + hy) continue;
      const ex = s.bx - s.ax, ez = s.bz - s.az, L2 = ex * ex + ez * ez;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / L2));
      best = Math.min(best, Math.hypot(x - s.ax - ex * t, z - s.az - ez * t) - s.c);
    }
    return best;
  }
}

const slabLoops = F => [...(F?.slab || []), ...(F?.slabLive || [])];

export function siteClearance(data) {
  const C = new Clearance();
  const L = data.levels || {};
  const S = data.site || {};
  const firstKey = Object.keys(data.floors || {})[0];
  const GR = L['1F']?.ground ?? L[firstKey]?.slab0 ?? -0.15;
  const HOUSE = 0.22;

  for (const f of Object.keys(data.floors || {})) {
    const F = data.floors[f], Lv = L[f];
    if (!F || !Lv) continue;
    C.loops(slabLoops(F), (Lv.slab0 ?? Lv.floor - 0.25) - 0.1, Lv.ceil + 0.25, HOUSE, 'house');
    C.loops(F.walls || [], Lv.floor - 0.1, Lv.ceil + 0.25, 0.18, 'wall');
    for (const w of F.windows || []) if (w.a && w.b) C.seg(w.a, w.b, Lv.floor, Lv.ceil + 0.1, 0.2, 'glass');
    if (F.roof && F.roof.slab) C.loops(F.roof.slab, F.roof.y[0] - 0.05, F.roof.y[1] + (F.roof.up || 0) + 0.05, HOUSE, 'house');
    if (F.porch) C.rect(F.porch, GR - 0.6, Lv.ceil + 0.5, HOUSE, 'house');
  }

  if (S.boundary && S.boundary.length) {
    const wallTop = GR + (S.wallH || 2.2) + 0.25;
    C.loops(S.boundary, GR - 0.6, wallTop, 0.12, 'boundary');
    const bSegs = C.segs.filter(s => s.tag === 'boundary');
    let cx = 0, cz = 0;
    for (const s of bSegs) { cx += (s.ax + s.bx) / 2; cz += (s.az + s.bz) / 2; }
    if (bSegs.length) C.fence = { o: [cx / bSegs.length, cz / bSegs.length], segs: bSegs };
  }
  if (S.void && S.void.length) C.loops([S.void], GR - 6, GR + (S.voidCap || 0.3) + 0.4, 0.12, 'void');
  for (const lw of S.lightwells || []) C.rect(lw.r, GR - 6, GR + 0.35, 0.08, 'lightwell');
  return C;
}

export function floorClearance(data, f) {
  const C = new Clearance();
  const F = data.floors?.[f], Lv = data.levels?.[f];
  if (!F || !Lv) return C;
  const y0 = Math.min(Lv.floor, Lv.low ?? Lv.floor) - 0.2, yc = Lv.ceil;
  C.loops([...(F.walls || []), ...(F.wallsLow || [])], y0, yc + 0.6, 0.15, 'wall');
  for (const g of F.glass || []) {
    if (Array.isArray(g)) C.seg([g[0], g[1]], [g[2], g[3]], y0, yc + 0.05, 0.15, 'glass');
    else if (g.a && g.b) C.seg(g.a, g.b, y0, yc + 0.05, 0.15, 'glass');
  }
  for (const w of F.windows || []) if (w.a && w.b) C.seg(w.a, w.b, y0, yc + 0.05, 0.15, 'glass');
  for (const r of F.rail || []) {
    const pts = Array.isArray(r) ? r : r.p;
    const ry = Array.isArray(r) ? Lv.floor : (r.y ?? Lv.floor);
    for (let i = 1; i < (pts || []).length; i++) C.seg(pts[i - 1], pts[i], ry - 0.2, ry + 1.2, 0.12, 'rail');
  }
  C.loops(F.parapet || [], y0, Lv.floor + 1.2, 0.12, 'parapet');
  if (F.roof && F.roof.slab) C.loops(F.roof.slab, F.roof.y[0] - 0.05, F.roof.y[1] + (F.roof.up || 0) + 0.05, 0.15, 'roof');
  if (F.garden && F.garden.loop) C.loops([F.garden.loop], y0, (data.levels['1F']?.ground ?? 0) + 0.3, 0.12, 'garden');
  return C;
}
