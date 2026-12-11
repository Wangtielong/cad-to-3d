// Opening frame solver (pure, no three.js): probes the real CAD wall solids on both sides of a door/window opening
// and returns the wall centreline, the exact wall faces (both normal sides) and the two jamb faces along the opening,
// so headers and window lintels/spandrels close flush against adjoining walls — no step-outs, no vertical cracks.
//
// Offsets are measured along n = left normal of a→b, distances along u = a→b.
//   lo / hi     : wall faces (normal offsets) shared by both jambs (intersection → never proud of a thinner jamb)
//   sA / sB     : jamb faces along u (sA near a, sB near b), measured on the frame centreline
//   extA / extB : how far a header may run on into each jamb mass (≤ 6 cm, never through the far face)

const pipL = (L, x, z) => {
  let c = false;
  for (let i = 0, j = L.length - 1; i < L.length; j = i++) {
    const [xa, za] = L[i], [xb, zb] = L[j];
    if ((za > z) !== (zb > z) && x < (xb - xa) * (z - za) / (zb - za) + xa) c = !c;
  }
  return c;
};

export function makeInWall(walls) {
  const items = (walls || []).map(L => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of L) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { L, x0, x1, z0, z1 };
  });
  return (x, z) => {
    for (const it of items) if (x >= it.x0 && x <= it.x1 && z >= it.z0 && z <= it.z1 && pipL(it.L, x, z)) return true;
    return false;
  };
}

export function openingFrame(inW, a, b, tDecl = 0.2) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
  if (L < 0.05) return null;
  const u = [dx / L, dz / L], n = [-u[1], u[0]];
  const at = (s, o) => [a[0] + u[0] * s + n[0] * o, a[1] + u[1] * s + n[1] * o];
  const W = (s, o) => { const p = at(s, o); return inW(p[0], p[1]); };
  const R = 0.32, ST = 0.0025;
  const OFFS = [0];
  for (let k = 1; k <= 30; k++) OFFS.push(k * 0.01, -k * 0.01);

  // refine a boundary between s_in (inside wall) and s_out (outside) along u at offset o
  const refineU = (sIn, sOut, o) => { for (let i = 0; i < 14; i++) { const m = (sIn + sOut) / 2; if (W(m, o)) sIn = m; else sOut = m; } return (sIn + sOut) / 2; };
  const refineO = (s, oIn, oOut) => { for (let i = 0; i < 14; i++) { const m = (oIn + oOut) / 2; if (W(s, m)) oIn = m; else oOut = m; } return (oIn + oOut) / 2; };

  const extent = (s, o) => {
    let hi = o, lo = o;
    while (hi - o < R && W(s, hi + ST)) hi += ST;
    while (o - lo < R && W(s, lo - ST)) lo -= ST;
    return {
      lo: o - lo >= R ? null : refineO(s, lo, lo - ST),
      hi: hi - o >= R ? null : refineO(s, hi, hi + ST),
    };
  };

  // jamb at one end: first wall solid met marching outward from inside the opening
  const jamb = dir => {
    const s0 = dir < 0 ? 0 : L;
    let hit = null;
    for (let d = -Math.min(0.15, L * 0.3); d <= 0.4 && !hit; d += 0.01) {
      for (const o of OFFS) if (W(s0 + dir * d, o)) { hit = { d, o }; break; }
    }
    if (!hit) return null;
    const face = refineU(s0 + dir * hit.d, s0 + dir * (hit.d - 0.01), hit.o);
    let lo = null, hi = null;
    for (const dd of [0.03, 0.1, 0.2]) {
      const s = face + dir * dd;
      if (!W(s, hit.o)) continue;
      const e = extent(s, hit.o);
      if (e.lo !== null) lo = lo === null ? e.lo : Math.max(lo, e.lo);
      if (e.hi !== null) hi = hi === null ? e.hi : Math.min(hi, e.hi);
    }
    return { face, o: hit.o, lo, hi };
  };

  const jA = jamb(-1), jB = jamb(1);
  const pick = (x, y, f, dflt) => (x !== null && x !== undefined && y !== null && y !== undefined) ? f(x, y) : (x ?? y ?? dflt);
  const lo = pick(jA?.lo, jB?.lo, Math.max, -tDecl / 2);
  const hi = pick(jA?.hi, jB?.hi, Math.min, tDecl / 2);
  const c = (lo + hi) / 2;

  // jamb faces along u on the centreline
  const faceToward = dir => {
    for (let s = L / 2; Math.abs(s - L / 2) <= L / 2 + 0.45; s += dir * 0.005) {
      if (W(s, c)) return refineU(s, s - dir * 0.005, c);
    }
    return dir < 0 ? 0 : L;
  };
  const sA = faceToward(-1), sB = faceToward(1);
  const depth = (s0, dir) => { let d = 0; while (d < 0.2 && W(s0 + dir * (d + 0.004), c)) d += 0.004; return d; };
  const extA = Math.max(0, Math.min(0.06, depth(sA, -1) - 0.004));
  const extB = Math.max(0, Math.min(0.06, depth(sB, 1) - 0.004));

  return { a, u, n, L, lo, hi, c, sA, sB, extA, extB, jA, jB, at };
}
