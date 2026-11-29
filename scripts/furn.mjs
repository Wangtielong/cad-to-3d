// Universal CAD furniture/cabinet/fixture OBB extractor (4 cm raster -> island flood -> oriented bounding box).
// Zero external dependencies. Use this instead of hand-guessing furniture coordinates!
const R = 0.04;

function hull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

export function obb(pts) {
  const H = pts.length > 2 ? hull(pts) : pts;
  let best = null;
  const tryAng = a => {
    const c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of H) {
      const u = x * c + z * s, v = -x * s + z * c;
      if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A * 0.96) best = { A, a, u0, u1, v0, v1 };
  };
  tryAng(0);
  for (let i = 0; i < H.length; i++) {
    const p = H[i], q = H[(i + 1) % H.length];
    tryAng(Math.atan2(q[1] - p[1], q[0] - p[0]));
  }
  const { a, u0, u1, v0, v1 } = best, c = Math.cos(a), s = Math.sin(a);
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  let L = u1 - u0 + R, W = v1 - v0 + R, ang = a;
  if (W > L) { [L, W] = [W, L]; ang += Math.PI / 2; }
  ang = Math.atan2(Math.sin(ang), Math.cos(ang));
  if (ang > Math.PI / 2) ang -= Math.PI;
  else if (ang <= -Math.PI / 2) ang += Math.PI;
  return { cx: cu * c - cv * s, cz: cu * s + cv * c, L, W, ang };
}

function islands(nx, nz, solid, line, x0, z0, emit) {
  const N = nx * nz, lab = new Int32Array(N), st = new Int32Array(N);
  let id = 0;
  for (let s = 0; s < N; s++) {
    if (!solid[s] || lab[s]) continue;
    id++; let t = 0; const cells = [];
    st[t++] = s; lab[s] = id;
    while (t) {
      const k = st[--t], i = k % nx; cells.push(k);
      for (const q of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k >= nx ? k - nx : -1, k < N - nx ? k + nx : -1]) {
        if (q >= 0 && solid[q] && !lab[q]) { lab[q] = id; st[t++] = q; }
      }
    }
    emit(cells);
  }
}

function pieceOf(cells, nx, solid, line, x0, z0) {
  const pts = [];
  let lines = 0;
  for (const k of cells) {
    const i = k % nx, j = (k / nx) | 0;
    if (line && line[k]) lines++;
    if (!solid[k - 1] || !solid[k + 1] || !solid[k - nx] || !solid[k + nx]) pts.push([x0 + (i + 0.5) * R, z0 + (j + 0.5) * R]);
  }
  const A = cells.length * R * R, b = obb(pts);
  return { A, fill: A / Math.max(1e-6, b.L * b.W), lineFrac: line ? lines / cells.length : 0, ...b };
}

function split(cells, nx, nz, solid, line, x0, z0, out, src) {
  const N = nx * nz, inC = new Uint8Array(N);
  for (const k of cells) inC[k] = 1;
  const ring = new Uint8Array(N);
  for (const k of cells) {
    for (let d = 1; d <= 2; d++) {
      if (!inC[k - d] || !inC[k + d] || !inC[k - d * nx] || !inC[k + d * nx]) { ring[k] = 1; break; }
    }
  }
  const face = new Uint8Array(N);
  for (const k of cells) if (!line[k]) face[k] = 1;
  const faces = [];
  islands(nx, nz, face, null, x0, z0, fc => faces.push(fc));
  faces.sort((a, b) => b.length - a.length);
  const whole = pieceOf(cells, nx, solid, line, x0, z0);
  const big = faces[0];
  const touches = big && big.some(k => ring[k] || ring[k - 1] || ring[k + 1] || ring[k - nx] || ring[k + nx]);
  if (big && touches && big.length >= cells.length * 0.32 && whole.fill > 0.8) {
    out.push({ src, ...whole, type: 'rug' });
    const rest = new Uint8Array(N), bigS = new Set(big);
    for (const k of cells) if (!bigS.has(k) && !ring[k]) rest[k] = 1;
    islands(nx, nz, rest, null, x0, z0, c2 => {
      if (c2.length * R * R < 0.06) return;
      out.push({ src, ...pieceOf(c2, nx, rest, line, x0, z0) });
    });
    return;
  }
  for (const fc of faces) {
    if (fc.length * R * R < 0.07) continue;
    const g = new Uint8Array(N);
    for (const k of fc) g[k] = 1;
    for (const k of fc) for (const q of [k - 1, k + 1, k - nx, k + nx]) if (inC[q] && line[q]) g[q] = 1;
    const cl = [];
    for (let k = 0; k < N; k++) if (g[k]) cl.push(k);
    out.push({ src, ...pieceOf(cl, nx, g, null, x0, z0), part: true });
  }
}

function looksSingle(p) {
  const { L, W } = p;
  if (L >= 1.85 && L <= 2.45 && W >= 1.45 && W <= 2.3) return true;
  if (L >= 1.5 && L <= 4.8 && W >= 0.72 && W <= 1.25) return true;
  return false;
}

// layers: { furn: [[x0,z0,x1,z1],...], hiCab: [...], loCab: [...], fixt: [...] }
export function furniturePieces(layers, keep) {
  const all = Object.values(layers).flat();
  if (!all.length) return [];
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [a, b, c, d] of all) {
    x0 = Math.min(x0, a, c); z0 = Math.min(z0, b, d);
    x1 = Math.max(x1, a, c); z1 = Math.max(z1, b, d);
  }
  x0 -= 0.5; z0 -= 0.5; x1 += 0.5; z1 += 0.5;
  const nx = Math.ceil((x1 - x0) / R), nz = Math.ceil((z1 - z0) / R), N = nx * nz;
  const pieces = [];
  for (const [src, segs] of Object.entries(layers)) {
    if (!segs.length) continue;
    const g = new Uint8Array(N);
    for (const [a, b, c, d] of segs) {
      const n = Math.max(1, Math.ceil(Math.hypot(c - a, d - b) / (R * 0.4)));
      for (let k = 0; k <= n; k++) {
        const t = k / n, i = Math.floor((a + (c - a) * t - x0) / R), j = Math.floor((b + (d - b) * t - z0) / R);
        if (i >= 0 && j >= 0 && i < nx && j < nz) g[j * nx + i] = 1;
      }
    }
    const out = new Uint8Array(N), st = new Int32Array(N); let t = 0;
    const push = k => { if (out[k] || g[k]) return; out[k] = 1; st[t++] = k; };
    for (let i = 0; i < nx; i++) { push(i); push((nz - 1) * nx + i); }
    for (let j = 0; j < nz; j++) { push(j * nx); push(j * nx + nx - 1); }
    while (t) {
      const k = st[--t], i = k % nx;
      if (i > 0) push(k - 1); if (i < nx - 1) push(k + 1);
      if (k >= nx) push(k - nx); if (k < N - nx) push(k + nx);
    }
    const solid = out.map(v => v ^ 1);
    islands(nx, nz, solid, g, x0, z0, cells => {
      const A = cells.length * R * R;
      if (A < 0.05) return;
      const p = pieceOf(cells, nx, solid, g, x0, z0);
      if (keep && !keep(p.cx, p.cz)) return;
      if (src === 'furn' && A > 2.2 && !looksSingle(p)) split(cells, nx, nz, solid, g, x0, z0, pieces, src);
      else pieces.push({ src, ...p });
    });
  }
  return pieces;
}

export function classify(pieces, floorId = '1F') {
  const inside = (p, q) => {
    const c = Math.cos(p.ang), s = Math.sin(p.ang), dx = q.cx - p.cx, dz = q.cz - p.cz;
    return Math.abs(dx * c + dz * s) < p.L / 2 && Math.abs(-dx * s + dz * c) < p.W / 2;
  };
  for (const p of pieces) {
    if (p.type) continue;
    const { L, W, A, fill, src } = p;
    if (W < 0.16) { p.type = 'drop'; continue; }
    let type = 'block';
    const round = Math.abs(L - W) < 0.1 * L && fill > 0.72 && fill < 0.86;
    if (src === 'hiCab') type = W <= 0.75 ? 'tall' : 'low';
    else if (src === 'loCab') type = 'low';
    else if (src === 'fixt') {
      if (L > 1.4 && L < 2.1 && W > 0.65 && W < 1.2) type = 'ovalTub';
      else if (L < 0.85 && W < 0.75) type = 'sanitary';
      else if (L > 0.9 && W < 0.75) type = 'vanity';
      else type = 'low';
    } else {
      if (floorId === 'B1' && L > 4.2 && L < 5.6 && W > 1.7 && W < 2.4) type = 'car';
      else if (round && L > 1.35 && L < 3.6) type = 'roundDining';
      else if (round && L > 0.9 && L <= 1.35) type = 'roundTable';
      else if (round && L <= 0.62) type = 'roundCoffee';
      else if (L >= 1.85 && L <= 2.45 && W >= 1.45 && W <= 2.3) type = 'bed';
      else if (L >= 1.9 && L <= 2.3 && W >= 0.95 && W < 1.45) type = 'bed';
      else if (L >= 1.5 && L <= 4.8 && W >= 0.72 && W <= 1.25 && fill > 0.78) type = 'sofa';
      else if (L >= 1.8 && L <= 4.8 && W > 1.25 && W <= 3.6 && fill < 0.8) type = 'sectional';
      else if (L >= 0.62 && L <= 1.15 && W >= 0.58) type = 'armchair';
      else if (L >= 0.36 && L < 0.62 && W >= 0.34) type = 'chair';
      else if (L > 1.15 && L <= 7.5 && W >= 0.72 && W <= 1.9 && fill > 0.82) type = 'table';
      else if (L > 1.0 && W < 0.72 && fill > 0.8) type = 'console';
      else if (A > 4.5 && fill > 0.85) type = 'rugish';
    }
    p.type = type;
  }
  const chairs = pieces.filter(p => p.type === 'chair' || p.type === 'armchair');
  for (const p of pieces.filter(p => p.type === 'sofa')) {
    const c = Math.cos(p.ang), s = Math.sin(p.ang); let a = 0, b = 0;
    for (const q of chairs) {
      const dx = q.cx - p.cx, dz = q.cz - p.cz;
      const u = dx * c + dz * s, v = -dx * s + dz * c;
      if (Math.abs(u) < p.L / 2 + 0.2 && Math.abs(v) < p.W / 2 + 0.7) { if (v > 0) a++; else b++; }
    }
    if (a >= 1 && b >= 1 && a + b >= 3) p.type = 'table';
  }
  for (const p of pieces) if (p.type === 'rugish') p.type = pieces.some(q => q !== p && inside(p, q)) ? 'rug' : 'block';
  for (const r of pieces.filter(p => p.type === 'rug')) {
    for (const q of pieces) {
      if (q !== r && inside(r, q) && ['table', 'block', 'console', 'roundTable'].includes(q.type) && q.L < 2.2) {
        q.type = q.type === 'roundTable' ? 'roundCoffee' : 'coffee';
      }
    }
  }
  return pieces;
}

export function toTuples(pieces, backSign = 1) {
  const r3 = v => Math.round(v * 1000) / 1000;
  return pieces
    .filter(p => p.type && p.type !== 'drop')
    .map(p => [p.type, r3(p.cx), r3(p.cz), r3(p.L), r3(p.W), Math.round(p.ang * 10000) / 10000, backSign]);
}
