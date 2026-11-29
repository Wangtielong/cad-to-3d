// Universal raster-morphology grid helpers for CAD -> data/white.json geometry extraction.
// Zero external dependencies. Operates in world metres (+X east, +Z south) at default 5 cm resolution.
export function makeGrid(X0, Z0, X1, Z1, G = 0.05) {
  const NX = Math.ceil((X1 - X0) / G), NZ = Math.ceil((Z1 - Z0) / G), N = NX * NZ;
  const r2 = v => Math.round(v * 100) / 100;
  const r3 = v => Math.round(v * 1000) / 1000;
  const at = (m, x, z) => {
    const i = Math.floor((x - X0) / G), j = Math.floor((z - Z0) / G);
    return i >= 0 && j >= 0 && i < NX && j < NZ ? m[j * NX + i] : 0;
  };

  function raster(segs, m = new Uint8Array(N)) {
    for (const [a, b, c, d] of segs) {
      const n = Math.max(1, Math.ceil(Math.hypot(c - a, d - b) / (G * 0.5)));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const i = Math.floor((a + (c - a) * t - X0) / G);
        const j = Math.floor((b + (d - b) * t - Z0) / G);
        if (i >= 0 && j >= 0 && i < NX && j < NZ) m[j * NX + i] = 1;
      }
    }
    return m;
  }

  // Even-odd scanline fill of polygon loops (holes handled automatically by parity)
  function fillLoops(loops, m = new Uint8Array(N)) {
    const edges = [];
    for (const L of loops) {
      for (let i = 0; i < L.length; i++) {
        const a = L[i], b = L[(i + 1) % L.length];
        if (a[1] !== b[1]) edges.push(a, b);
      }
    }
    for (let j = 0; j < NZ; j++) {
      const z = Z0 + (j + 0.5) * G, xs = [];
      for (let e = 0; e < edges.length; e += 2) {
        const [xa, za] = edges[e], [xb, zb] = edges[e + 1];
        if ((za > z) !== (zb > z)) xs.push(xa + (z - za) / (zb - za) * (xb - xa));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - X0) / G - 0.5));
        const i1 = Math.min(NX - 1, Math.floor((xs[k + 1] - X0) / G - 0.5));
        for (let i = i0; i <= i1; i++) m[j * NX + i] = 1;
      }
    }
    return m;
  }

  function rectMask(rs, m = new Uint8Array(N)) {
    for (const [a, b, c, d] of rs) {
      const i0 = Math.max(0, Math.round((Math.min(a, c) - X0) / G));
      const i1 = Math.min(NX, Math.round((Math.max(a, c) - X0) / G));
      const j0 = Math.max(0, Math.round((Math.min(b, d) - Z0) / G));
      const j1 = Math.min(NZ, Math.round((Math.max(b, d) - Z0) / G));
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) m[j * NX + i] = 1;
    }
    return m;
  }

  function dilate(m, r) {
    if (r <= 0) return m.slice();
    const t = new Uint8Array(N), o = new Uint8Array(N);
    for (let j = 0; j < NZ; j++) {
      let c = 0; const row = j * NX;
      for (let i = -r; i < NX; i++) {
        if (i + r < NX && m[row + i + r]) c++;
        if (i - r - 1 >= 0 && m[row + i - r - 1]) c--;
        if (i >= 0) t[row + i] = c > 0 ? 1 : 0;
      }
    }
    for (let i = 0; i < NX; i++) {
      let c = 0;
      for (let j = -r; j < NZ; j++) {
        if (j + r < NZ && t[(j + r) * NX + i]) c++;
        if (j - r - 1 >= 0 && t[(j - r - 1) * NX + i]) c--;
        if (j >= 0) o[j * NX + i] = c > 0 ? 1 : 0;
      }
    }
    return o;
  }

  const inv = m => m.map(v => v ^ 1);
  const erode = (m, r) => inv(dilate(inv(m), r));
  const close = (m, r) => erode(dilate(m, r), r);
  const open = (m, r) => dilate(erode(m, r), r);
  const OR = (a, b) => a.map((v, k) => v | b[k]);
  const AND = (a, b) => a.map((v, k) => v & b[k]);
  const ANDNOT = (a, b) => a.map((v, k) => v & (b[k] ^ 1));

  function floodExterior(barrier) {
    const out = new Uint8Array(N), st = new Int32Array(N);
    let t = 0;
    const push = k => { if (out[k] || barrier[k]) return; out[k] = 1; st[t++] = k; };
    for (let i = 0; i < NX; i++) { push(i); push((NZ - 1) * NX + i); }
    for (let j = 0; j < NZ; j++) { push(j * NX); push(j * NX + NX - 1); }
    while (t) {
      const k = st[--t], i = k % NX;
      if (i > 0) push(k - 1);
      if (i < NX - 1) push(k + 1);
      if (k >= NX) push(k - NX);
      if (k < N - NX) push(k + NX);
    }
    return out;
  }

  function components(m, minCells = 1) {
    const lab = new Int32Array(N), comps = [], st = new Int32Array(N);
    for (let s = 0; s < N; s++) {
      if (!m[s] || lab[s]) continue;
      const id = comps.length + 1; let t = 0, n = 0;
      st[t++] = s; lab[s] = id;
      while (t) {
        const k = st[--t], i = k % NX; n++;
        for (const q of [i > 0 ? k - 1 : -1, i < NX - 1 ? k + 1 : -1, k >= NX ? k - NX : -1, k < N - NX ? k + NX : -1]) {
          if (q >= 0 && m[q] && !lab[q]) { lab[q] = id; st[t++] = q; }
        }
      }
      comps.push({ id, n });
    }
    const keep = new Set(comps.filter(c => c.n >= minCells).map(c => c.id));
    const out = new Uint8Array(N);
    for (let k = 0; k < N; k++) if (keep.has(lab[k])) out[k] = 1;
    return { mask: out, lab, comps };
  }

  function rects(m) {
    const left = m.slice(), out = [];
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      if (!left[j * NX + i]) continue;
      let w = 1; while (i + w < NX && left[j * NX + i + w]) w++;
      let h = 1;
      outer: while (j + h < NZ) {
        for (let a = 0; a < w; a++) if (!left[(j + h) * NX + i + a]) break outer;
        h++;
      }
      for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) left[(j + b) * NX + i + a] = 0;
      out.push({ i, j, w, h, x0: X0 + i * G, z0: Z0 + j * G, x1: X0 + (i + w) * G, z1: Z0 + (j + h) * G });
    }
    return out;
  }

  function contours(m, { eps = 0.03, minArea = 0.02 } = {}) {
    const on = (i, j) => i >= 0 && j >= 0 && i < NX && j < NZ && m[j * NX + i];
    const edges = new Map();
    const add = (a, b, c, d) => { const k = a * 100003 + b; let l = edges.get(k); if (!l) edges.set(k, l = []); l.push([c, d]); };
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      if (!on(i, j)) continue;
      if (!on(i, j - 1)) add(i, j, i + 1, j);
      if (!on(i + 1, j)) add(i + 1, j, i + 1, j + 1);
      if (!on(i, j + 1)) add(i + 1, j + 1, i, j + 1);
      if (!on(i - 1, j)) add(i, j + 1, i, j);
    }
    const loops = [];
    for (const [k0, list] of edges) {
      while (list.length) {
        const si = Math.floor(k0 / 100003), sj = k0 - si * 100003;
        const L = [[si, sj]];
        let [ci, cj] = list.pop(), pi = si, pj = sj, ok = false;
        for (let q = 0; q < 1e7; q++) {
          if (ci === si && cj === sj) { ok = true; break; }
          L.push([ci, cj]);
          const l = edges.get(ci * 100003 + cj);
          if (!l || !l.length) break;
          const dx = ci - pi, dz = cj - pj; let bi = 0, bs = -9;
          l.forEach(([a, b], w) => {
            const ex = a - ci, ez = b - cj, cr = dx * ez - dz * ex, dt = dx * ex + dz * ez;
            const sc = cr > 0 ? 2 : dt > 0 ? 1 : 0;
            if (sc > bs) { bs = sc; bi = w; }
          });
          const [ni, nj] = l.splice(bi, 1)[0];
          pi = ci; pj = cj; ci = ni; cj = nj;
        }
        if (ok && L.length > 3) loops.push(L.map(([i, j]) => [X0 + i * G, Z0 + j * G]));
      }
    }
    const area = L => L.reduce((s, p, i) => { const q = L[(i + 1) % L.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
    const dp = (P, e) => {
      if (P.length < 3) return P;
      const a = P[0], b = P[P.length - 1], dx = b[0] - a[0], dz = b[1] - a[1], Ln = Math.hypot(dx, dz) || 1e-9;
      let best = -1, bi = 0;
      for (let i = 1; i < P.length - 1; i++) {
        const d = Math.abs((P[i][0] - a[0]) * dz - (P[i][1] - a[1]) * dx) / Ln;
        if (d > best) { best = d; bi = i; }
      }
      return best <= e ? [a, b] : [...dp(P.slice(0, bi + 1), e).slice(0, -1), ...dp(P.slice(bi), e)];
    };
    const simp = L => {
      let far = 0, fd = -1;
      L.forEach((p, i) => { const d = Math.hypot(p[0] - L[0][0], p[1] - L[0][1]); if (d > fd) { fd = d; far = i; } });
      return [...dp(L.slice(0, far + 1), eps).slice(0, -1), ...dp([...L.slice(far), L[0]], eps).slice(0, -1)];
    };
    return loops.map(simp).map(L => L.map(([x, z]) => [r3(x), r3(z)])).filter(L => L.length >= 3 && Math.abs(area(L)) >= minArea);
  }

  // Convenience: extract merged window/glazing centerlines from CAD window layer segments
  function extractGlass(winSegs, { closeR = 3, minCells = 12, minLen = 0.45 } = {}) {
    const glassM = components(close(raster(winSegs), closeR), minCells).mask;
    const c = components(glassM);
    const bb = new Map();
    for (let k = 0; k < N; k++) {
      const id = c.lab[k]; if (!id) continue;
      const i = k % NX, j = (k / NX) | 0;
      let b = bb.get(id); if (!b) bb.set(id, b = [i, j, i, j]);
      b[0] = Math.min(b[0], i); b[1] = Math.min(b[1], j);
      b[2] = Math.max(b[2], i); b[3] = Math.max(b[3], j);
    }
    const glass = [];
    for (const [i0, j0, i1, j1] of bb.values()) {
      const x0 = X0 + i0 * G, z0 = Z0 + j0 * G, x1 = X0 + (i1 + 1) * G, z1 = Z0 + (j1 + 1) * G;
      if (Math.max(x1 - x0, z1 - z0) < minLen) continue;
      if (x1 - x0 >= z1 - z0) glass.push([r2(x0), r2((z0 + z1) / 2), r2(x1), r2((z0 + z1) / 2)]);
      else glass.push([r2((x0 + x1) / 2), r2(z0), r2((x0 + x1) / 2), r2(z1)]);
    }
    const mask = rectMask(glass.map(([a, b, c2, d]) => a === c2 ? [a - 0.06, b, c2 + 0.06, d] : [a, b - 0.06, c2, d + 0.06]));
    return { glass, glassM: mask };
  }

  // Convenience: close double-line CAD wall segments into solid wall polygons, cutting out window openings
  function extractWalls(wallSegs, glassM = null, { closeR = 4, minCells = 16, eps = 0.025 } = {}) {
    let m = components(close(raster(wallSegs), closeR), minCells).mask;
    m = close(m, 1);
    if (glassM) m = ANDNOT(m, dilate(glassM, 1));
    return { mask: m, loops: contours(m, { eps, minArea: 0.02 }) };
  }

  return {
    X0, Z0, X1, Z1, G, NX, NZ, N, r2, r3, at,
    raster, fillLoops, rectMask, dilate, erode, close, open,
    inv, OR, AND, ANDNOT, floodExterior, components, rects, contours,
    extractGlass, extractWalls,
  };
}
