// Night lighting layer (bakes 4-channel architectural lighting per floor):
// 1) Per-room 4-channel independent control via RGBA FloatTexture (tNLK):
//      R = room fill   (环境漫反射)
//      G = task pool   (家具群重点光斑：沙发/茶桌/床头)
//      B = spill       (窗外/庭院溢光 — 可随窗帘开合实时裁切)
//      A = wall wash   (墙面洗墙灯槽 — 可先于主灯 0.5s 亮起)
// 2) Per-room colour temperature tint via RGBA FloatTexture (tNLC):
//      Allows simultaneous 3000K foyer/living, 2700K cigar/tea/master, 2200K night-up.
import * as THREE from 'three';

const RES = 0.15;
export const CATS = ['public', 'private', 'leisure', 'service', 'other'];
export const CAT_NAMES = { public: '公共', private: '私密', leisure: '休闲', service: '后勤', other: '走廊 / 其他' };
const CAT_RE = [
  ['service', /厨房|洗衣|库房|员工|车库|设备|储|保姆|家政|生活阳台|卫生间|客卫|主卫|卫浴/],
  ['private', /卧|衣帽|书房|长辈|儿童|客房|安全屋|套|卫浴|主卫|玄关/],
  ['leisure', /酒|雪茄|收藏|影|歌|健身|SPA|斯诺克|棋牌|泳池|音乐|品茗|休闲厅|花园/],
  ['public', /客厅|门厅|茶|家庭|餐|宴|起居|休闲|私享|楼梯|中庭|庭|廊|挑空|露台|阳台/],
];
const catOf = name => (CAT_RE.find(([, re]) => re.test(name)) || ['other'])[0];

export const SCENES = [
  // Balanced slate-twilight night lighting: 2900K champagne warmth + crystal-clear glass (low glass glow avoids orange wash)
  { id: 'all', name: '全屋', k: 2900, fill: 0.50, pool: 0.78, wash: 0.65, spill: 0.46, glow: 0.12, rooms: { public: 1, private: 0.92, leisure: 1, service: 0.54, other: 0.68 } },
  { id: 'host', name: '会客', k: 3000, fill: 0.48, pool: 0.92, wash: 0.75, spill: 0.48, glow: 0.14, rooms: { public: 1.08, private: 0.14, leisure: 0.9, service: 0.42, other: 0.58 } },
  { id: 'rest', name: '就寝', k: 2450, fill: 0.24, pool: 0.46, wash: 0.52, spill: 0.16, glow: 0.06, rooms: { public: 0.12, private: 1, leisure: 0.06, service: 0.08, other: 0.24 } },
  { id: 'gallery', name: '展陈', k: 3500, fill: 0.26, pool: 0.55, wash: 1.12, spill: 0.28, glow: 0.10, rooms: { public: 1, private: 1, leisure: 1, service: 0.7, other: 0.88 } },
];

export function kelvin(K, out = new THREE.Color()) {
  const t = K / 100;
  const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332);
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -0.0755);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const c = v => Math.min(1, Math.max(0, v / 255));
  out.setRGB(c(r), c(g), c(b), THREE.SRGBColorSpace);
  const m = Math.max(out.r, out.g, out.b);
  return out.multiplyScalar(1 / m);
}

export function bakeFloor(F, labels = []) {
  const t0 = performance.now();
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const L of F.slab) for (const [x, z] of L) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  x0 -= 7; x1 += 7; z0 -= 7; z1 += 7;
  const W = Math.ceil((x1 - x0) / RES), H = Math.ceil((z1 - z0) / RES), N = W * H;
  const cv = new OffscreenCanvas(W, H), g = cv.getContext('2d', { willReadFrequently: true });
  const X = x => (x - x0) / RES, Z = z => (z - z0) / RES;
  const mask = draw => {
    g.clearRect(0, 0, W, H); g.fillStyle = g.strokeStyle = '#fff'; draw();
    const d = g.getImageData(0, 0, W, H).data, m = new Uint8Array(N);
    for (let i = 0; i < N; i++) m[i] = d[i * 4 + 3] > 127 ? 1 : 0;
    return m;
  };
  const poly = loops => { g.beginPath(); for (const L of loops) { L.forEach(([x, z], i) => i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))); g.closePath(); } g.fill('nonzero'); };
  const inner = mask(() => poly(F.inner || []));
  const wall = mask(() => poly(F.walls || []));
  const glass = mask(() => { g.lineWidth = 1.6; g.lineCap = 'square'; g.beginPath(); for (const [ax, az, bx, bz] of F.glass || []) { g.moveTo(X(ax), Z(az)); g.lineTo(X(bx), Z(bz)); } g.stroke(); });
  const free = new Uint8Array(N);
  for (let i = 0; i < N; i++) free[i] = inner[i] && !wall[i] && !glass[i] ? 1 : 0;

  const d = new Float32Array(N);
  {
    const INF = 1e9, D = Math.SQRT2;
    for (let i = 0; i < N; i++) d[i] = free[i] ? INF : 0;
    for (let y = 1; y < H; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (d[i]) d[i] = Math.min(d[i], d[i - 1] + 1, d[i - W] + 1, d[i - W - 1] + D, d[i - W + 1] + D); }
    for (let y = H - 2; y >= 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; if (d[i]) d[i] = Math.min(d[i], d[i + 1] + 1, d[i + W] + 1, d[i + W + 1] + D, d[i + W - 1] + D); }
    for (let i = 0; i < N; i++) d[i] = d[i] >= INF ? 0 : d[i] * RES;
  }

  const id = new Uint8Array(N);
  {
    const lab = new Int32Array(N).fill(-1), comps = [];
    const flood = (start, ok) => { const st = [start], cells = []; lab[start] = comps.length; while (st.length) { const i = st.pop(); cells.push(i); for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < N && lab[j] < 0 && ok(j)) { lab[j] = comps.length; st.push(j); } } comps.push(cells); };
    for (let i = 0; i < N; i++) if (lab[i] < 0 && free[i] && d[i] >= 0.5) flood(i, j => free[j] && d[j] >= 0.5);
    let q = []; for (let i = 0; i < N; i++) if (lab[i] >= 0) q.push(i);
    while (q.length) { const nq = []; for (const i of q) for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < N && free[j] && lab[j] < 0) { lab[j] = lab[i]; nq.push(j); } q = nq; }
    for (let i = 0; i < N; i++) if (free[i] && lab[i] < 0) flood(i, j => free[j] && lab[j] < 0);
    const order = comps.map((c, k) => k).sort((a, b) => comps[b].length - comps[a].length);
    const map = new Int32Array(comps.length).fill(255); order.slice(0, 250).forEach((k, n) => { map[k] = n + 1; });
    for (let i = 0; i < N; i++) if (lab[i] >= 0) id[i] = map[lab[i]];
  }
  const names = new Array(256).fill('');
  {
    const seeds = [];
    for (const Lb of labels) {
      if (Lb.v) continue;                                  // open-air / void labels are not rooms
      const cx = Math.round(X(Lb.p[0])), cz = Math.round(Z(Lb.p[1]));
      let hit = -1;
      for (let rr = 0; rr <= 14 && hit < 0; rr++) for (let dz = -rr; dz <= rr && hit < 0; dz++) for (let dx = -rr; dx <= rr && hit < 0; dx++) {
        const x = cx + dx, z = cz + dz, i = z * W + x; if (x >= 0 && x < W && z >= 0 && z < H && id[i] && id[i] !== 255) hit = i;
      }
      if (hit >= 0) seeds.push({ i: hit, room: id[hit], name: Lb.n });
    }
    let next = 1; for (let i = 0; i < N; i++) if (id[i] !== 255) next = Math.max(next, id[i] + 1);
    const byRoom = new Map(); for (const sd of seeds) { if (!byRoom.has(sd.room)) byRoom.set(sd.room, []); byRoom.get(sd.room).push(sd); }
    for (const [room, list] of byRoom) {
      list.forEach((sd, k) => { sd.id = k === 0 ? room : next < 255 ? next++ : room; if (!names[sd.id]) names[sd.id] = sd.name; });
      if (list.length < 2) continue;
      const own = new Int16Array(N).fill(-1); let q = [];
      for (const sd of list) { own[sd.i] = sd.id; q.push(sd.i); }
      while (q.length) { const nq = []; for (const i of q) for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < N && id[j] === room && own[j] < 0) { own[j] = own[i]; nq.push(j); } q = nq; }
      for (let i = 0; i < N; i++) if (own[i] >= 0) id[i] = own[i];
    }
  }
  const rooms = Array.from({ length: 256 }, (_, k) => ({ id: k, cells: 0, bx0: 1e9, bx1: -1e9, bz0: 1e9, bz1: -1e9, name: names[k], cat: names[k] ? catOf(names[k]) : 'other' }));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const r = rooms[id[y * W + x]]; if (!r.id) continue; r.cells++; r.bx0 = Math.min(r.bx0, x); r.bx1 = Math.max(r.bx1, x); r.bz0 = Math.min(r.bz0, y); r.bz1 = Math.max(r.bz1, y); }

  const R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N), A = new Float32Array(N);
  const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hash = k => { const s = Math.sin(k * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };
  for (let i = 0; i < N; i++) {
    if (!free[i]) continue;
    const r = rooms[id[i]], area = r.cells * RES * RES;
    const base = area < 4 ? 0.72 : 0.88 + 0.12 * hash(r.id);
    R[i] = base * (0.85 + 0.15 * ss(0.15, 1.5, d[i]));
    A[i] = Math.exp(-Math.max(0, d[i] - 0.22) / 0.34);
  }
  {
    const TASK = { table: 1, roundTable: 0.85, roundDining: 1, snooker: 1, coffee: 0.9, roundCoffee: 0.95, rug: 0.7, sectional: 0.85, sofa: 0.9, bed: 0.95, vanity: 0.5 };
    for (const [t, x, z, L, Wd, ang] of F.furniture || []) {
      const k = TASK[t]; if (!k) continue;
      const hl = L / 2, hw = Wd / 2, margin = t === 'rug' ? 0 : 0.32, fall = 0.58, reach = Math.hypot(hl, hw) + margin + fall * 2.2;
      const c = Math.cos(ang), sn = Math.sin(ang);
      const cx0 = Math.max(0, Math.floor(X(x - reach))), cx1 = Math.min(W - 1, Math.ceil(X(x + reach)));
      const cz0 = Math.max(0, Math.floor(Z(z - reach))), cz1 = Math.min(H - 1, Math.ceil(Z(z + reach)));
      const own = id[Math.round(Z(z)) * W + Math.round(X(x))];
      for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
        const i = cz * W + cx; if (!free[i] || (own && id[i] !== own)) continue;
        const dx = x0 + (cx + 0.5) * RES - x, dz = z0 + (cz + 0.5) * RES - z;
        const u = Math.abs(dx * c + dz * sn) - hl, v = Math.abs(-dx * sn + dz * c) - hw;
        const sd = Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0);
        const e = Math.max(0, sd - margin) / fall, val = k * Math.exp(-e * e);
        if (val > G[i]) G[i] = val;
      }
    }
  }
  {
    const out = new Uint8Array(N); for (let i = 0; i < N; i++) out[i] = !free[i] && !wall[i] ? 1 : 0;
    const dist = new Float32Array(N).fill(1e9); let q = [];
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      const i = y * W + x; if (!out[i]) continue;
      for (let dz = -2; dz <= 2 && dist[i]; dz++) for (let dx = -2; dx <= 2; dx++) { const j = i + dz * W + dx; if (free[j]) { dist[i] = 0; id[i] = id[j]; q.push(i); break; } }
    }
    const MAX = 5.4 / RES;
    while (q.length) {
      const nq = [];
      for (const i of q) for (const [o, w] of [[-1, 1], [1, 1], [-W, 1], [W, 1], [-W - 1, 1.414], [-W + 1, 1.414], [W - 1, 1.414], [W + 1, 1.414]]) {
        const j = i + o, nd = dist[i] + w; if (j < 0 || j >= N || !out[j] || nd > MAX || nd >= dist[j]) continue;
        dist[j] = nd; id[j] = id[i]; nq.push(j);
      }
      q = nq;
    }
    for (let i = 0; i < N; i++) if (out[i] && dist[i] < 1e9) B[i] = 0.96 * Math.exp(-dist[i] * RES / 1.5);
  }
  const px = new Uint8Array(N * 4);
  const blur = (src, ch) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, zz = y + dz; if (xx >= 0 && xx < W && zz >= 0 && zz < H) { s += src[zz * W + xx]; n++; } } px[(y * W + x) * 4 + ch] = Math.round(Math.min(1, s / n) * 255); } };
  blur(R, 0); blur(G, 1); blur(B, 2); blur(A, 3);
  const tex = new THREE.DataTexture(px, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const idTex = new THREE.DataTexture(id, W, H, THREE.RedFormat, THREE.UnsignedByteType); idTex.unpackAlignment = 1;
  idTex.magFilter = idTex.minFilter = THREE.NearestFilter; idTex.needsUpdate = true;

  // 4-channel room multipliers: [fill, pool, spill, wash] per room id (0..255)
  const K4 = new Float32Array(256 * 4).fill(1);
  const kTex = new THREE.DataTexture(K4, 256, 1, THREE.RGBAFormat, THREE.FloatType);
  kTex.magFilter = kTex.minFilter = THREE.NearestFilter; kTex.needsUpdate = true;

  // Per-room colour temperature tint: [r, g, b, 1] per room id (default 2900K neutral white multiplier)
  const C4 = new Float32Array(256 * 4).fill(1);
  const cTex = new THREE.DataTexture(C4, 256, 1, THREE.RGBAFormat, THREE.FloatType);
  cTex.magFilter = cTex.minFilter = THREE.NearestFilter; cTex.needsUpdate = true;

  const box = new THREE.Vector4(x0, z0, 1 / (W * RES), 1 / (H * RES));
  return { tex, idTex, kTex, K4, cTex, C4, box, rooms: rooms.filter(r => r.cells), ms: performance.now() - t0 };
}

export const NL = {
  uNLOn: { value: 0 },
  uNLFill: { value: new THREE.Color() },
  uNLPool: { value: new THREE.Color() },
  uNLWash: { value: new THREE.Color() },
  uNLSpill: { value: new THREE.Color() },
};

export function floorUniforms(bake, floorY, ceil) {
  return {
    ...NL,
    tNL: { value: bake.tex },
    tNLId: { value: bake.idTex },
    tNLK: { value: bake.kTex },
    tNLC: { value: bake.cTex },
    uNLBox: { value: bake.box },
    uNLFloor: { value: floorY },
    uNLCeil: { value: ceil },
  };
}

const HEAD = `
uniform sampler2D tNL; uniform sampler2D tNLId; uniform sampler2D tNLK; uniform sampler2D tNLC;
uniform vec4 uNLBox; uniform float uNLFloor; uniform float uNLCeil; uniform float uNLOn;
uniform vec3 uNLFill; uniform vec3 uNLPool; uniform vec3 uNLWash; uniform vec3 uNLSpill;
varying vec3 vNLPos; varying vec3 vNLNrm;`;

const BODY = `
if (uNLOn > 0.001) {
  vec3 nn = normalize(vNLNrm);
  float hh = vNLPos.y - uNLFloor;
  float inside = step(-0.08, hh) * (1.0 - smoothstep(uNLCeil - 0.35, uNLCeil + 0.05, hh));
  if (inside > 0.0) {
    vec2 uvN = (vNLPos.xz + nn.xz * 0.24 - uNLBox.xy) * uNLBox.zw;
    vec4 Ln = texture2D(tNL, uvN);
    vec2 Pq = (vNLPos.xz + nn.xz * 0.24) / 0.45 - 0.5, Pi = floor(Pq), Pf = fract(Pq);
    vec4 rk = vec4(0.0);
    vec3 rc = vec3(0.0);
    float rw = 0.0;
    for (int t = 0; t < 4; t++) {
      vec2 c = Pi + vec2(float(t - (t / 2) * 2), float(t / 2));
      vec2 wv = mix(1.0 - Pf, Pf, c - Pi);
      float rid = floor(texture2D(tNLId, ((c + 0.5) * 0.45 - uNLBox.xy) * uNLBox.zw).r * 255.0 + 0.5);
      float wt = wv.x * wv.y * step(0.5, rid) + 1e-4;
      float u = (rid + 0.5) / 256.0;
      rk += wt * texture2D(tNLK, vec2(u, 0.5));
      rc += wt * texture2D(tNLC, vec2(u, 0.5)).rgb;
      rw += wt;
    }
    rk /= rw;
    rc /= rw;
    float up = max(nn.y, 0.0), dn = max(-nn.y, 0.0), sd = 1.0 - abs(nn.y);
    float prof = mix(1.0, 0.55, smoothstep(0.2, 2.8, hh));
    vec3 e = uNLFill * Ln.r * rk.r * (up * 0.85 + sd * 0.6 * prof + dn * 0.25)
           + uNLPool * Ln.g * rk.g * (up * 1.15 + sd * 0.28 * prof)
           + uNLWash * Ln.a * rk.a * (sd * smoothstep(0.0, 0.55, hh) * mix(1.0, 0.58, smoothstep(1.0, 3.2, hh)) + up * 0.32)
           + uNLSpill * Ln.b * rk.b * (up + sd * 0.42);
    totalEmissiveRadiance += diffuseColor.rgb * e * rc * inside * uNLOn;
  }
}`;

export function injectNight(mat, U) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vNLPos; varying vec3 vNLNrm;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvNLPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vNLNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + BODY);
  };
  mat.customProgramCacheKey = () => 'nightlight-4ch';
  mat.needsUpdate = true;
}

const _cTmp = new THREE.Color();
export function setRoomChannels(bake, id, fill, pool, spill, wash) {
  const o = id * 4;
  bake.K4[o] = fill; bake.K4[o + 1] = pool; bake.K4[o + 2] = spill; bake.K4[o + 3] = wash;
}
export function setRoomKelvin(bake, id, K) {
  // Normalized relative to 2900K base so 2900K = (1,1,1)
  const base = kelvin(2900, new THREE.Color());
  kelvin(K, _cTmp);
  const o = id * 4;
  bake.C4[o] = _cTmp.r / Math.max(0.05, base.r);
  bake.C4[o + 1] = _cTmp.g / Math.max(0.05, base.g);
  bake.C4[o + 2] = _cTmp.b / Math.max(0.05, base.b);
  bake.C4[o + 3] = 1;
}

// shade: 0…1 share of window treatments drawn down → exterior spill and glass glow dim behind closed curtains
export function applyScene(sc, bakes, glassMats, night, shade = 0) {
  const c = kelvin(sc.k);
  NL.uNLFill.value.copy(c).multiplyScalar(sc.fill);
  NL.uNLPool.value.copy(c).multiplyScalar(sc.pool);
  NL.uNLWash.value.copy(c).multiplyScalar(sc.wash);
  NL.uNLSpill.value.copy(c).multiplyScalar(sc.spill * (1 - 0.6 * shade));
  NL.uNLOn.value = night;
  for (const b of bakes) {
    setRoomChannels(b, 0, sc.rooms.other, sc.rooms.other, sc.rooms.other, sc.rooms.other);
    for (const r of b.rooms) {
      const v = sc.rooms[r.cat] ?? 1;
      setRoomChannels(b, r.id, v, v, v, v);
    }
    setRoomChannels(b, 255, sc.rooms.other, sc.rooms.other, sc.rooms.other, sc.rooms.other);
    b.kTex.needsUpdate = true;
    b.cTex.needsUpdate = true;
  }
  for (const m of glassMats) { m.emissive.copy(c); m.emissiveIntensity = night * sc.glow * (1 - 0.5 * shade); }
}

export function lerpScene(a, b, t) {
  const L = (x, y) => x + (y - x) * t;
  return {
    k: L(a.k, b.k), fill: L(a.fill, b.fill), pool: L(a.pool, b.pool), wash: L(a.wash, b.wash), spill: L(a.spill, b.spill), glow: L(a.glow, b.glow),
    rooms: Object.fromEntries(CATS.map(k => [k, L(a.rooms[k] ?? 1, b.rooms[k] ?? 1)])),
  };
}
