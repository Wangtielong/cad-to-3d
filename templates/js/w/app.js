// Universal Architectural Gallery White-Model Viewer (flat / duplex / villa).
// Zero project-specific hardcoding: reads everything dynamically from data/white.json.
// Enforces: FOV 6° telephoto axonometric camera, NeutralToneMapping, 4096 PCF shadows, GTAO with clean
// transparency/hairline exclusions, 28° hairline edges, 4-channel baked night light, Style D leaf-card trees,
// and movable doors/curtains/lift via components.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { materials, cloneMats } from './build.js';
import { skyTexture, paintSky, lawnTexture, gravelTexture, poolFloorTexture } from './env.js';
import { bakeFloor, floorUniforms, injectNight, applyScene, SCENES, setRoomKelvin } from './nightlight.js';
import { buildGenericFloor, buildGenericSite } from './scene-builder.js';
import { buildComponents } from './components.js';
import { leafMaterial, mossMaterial } from './foliage.js';
import { createLightWellGlass } from './lightwell_glass.js';

const Q = new URLSearchParams(location.search);
const $ = s => document.querySelector(s);
const SHOT = Q.has('shot');
const C = h => new THREE.Color(h);
const DEG = THREE.MathUtils.degToRad;

// ---------- load data ----------
const data = await fetch('data/white.json?v=' + Date.now(), { cache: 'no-store' }).then(r => r.json());
const ORDER = Object.keys(data.floors).sort((a, b) => data.levels[a].floor - data.levels[b].floor);
const MULTI = ORDER.length > 1;
const TYPOLOGY = data.meta?.typology || (MULTI ? 'villa' : 'flat');

// Populate dynamic chrome from data.meta
const projTitle = data.meta?.project || '建筑白模';
const projKicker = data.meta?.kicker || (TYPOLOGY === 'flat' ? 'RESIDENTIAL FLAT' : TYPOLOGY === 'duplex' ? 'DUPLEX RESIDENCE' : 'RESIDENTIAL VILLA');
const projRange = ORDER.length > 1 ? `${ORDER[0]}–${ORDER[ORDER.length - 1]}` : ORDER[0];
const projSub = data.meta?.subtitle || '建筑白模';
document.title = `${projTitle} · ${projSub}`;
if ($('.brand .kicker')) $('.brand .kicker').textContent = projKicker;
if ($('.brand h1')) $('.brand h1').textContent = projTitle;
if ($('.brand .sub')) $('.brand .sub').innerHTML = `<span>${projRange}</span><em></em><span>${projSub}</span>`;
if ($('#veil .ld span')) $('#veil .ld span').textContent = projTitle;
if ($('.legend')) $('.legend').innerHTML = `<b></b>${data.meta?.legend || `${projRange} · ${projSub}`}`;

// ---------- renderer ----------
const PX_BUDGET = 4.5e6;
const DPR = Q.has('dpr') ? +Q.get('dpr') : Math.max(1, Math.min(devicePixelRatio || 1, 2, Math.sqrt(PX_BUDGET / Math.max(1, innerWidth * innerHeight))));
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: SHOT });
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
let shadowDirty = 2;
const markShadows = () => { shadowDirty = 2; };
$('#stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = C('#f0f0ef');

// ---------- compute scene bounds ----------
let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity, by0 = Infinity, by1 = -Infinity;
for (const f of ORDER) {
  const Lv = data.levels[f];
  by0 = Math.min(by0, Lv.slab0 ?? Lv.floor - 0.25);
  by1 = Math.max(by1, Lv.ceil);
  for (const L of [...(data.floors[f].slab || []), ...(data.floors[f].walls || [])]) {
    for (const [x, z] of L) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
  }
}
for (const L of [...(data.site?.terrace || []), ...(data.site?.deck || []), ...(data.site?.paving || []), ...(data.site?.boundary || [])]) {
  for (const [x, z] of L) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
}
const CX = (bx0 + bx1) / 2, CZ = (bz0 + bz1) / 2, CY = (by0 + by1) / 2;
const SPAN = Math.max(bx1 - bx0, bz1 - bz0, 8);

// ---------- telephoto axonometric camera ----------
const FOV = 6, K_DIST = 1 / (2 * Math.tan(DEG(FOV / 2)));
const camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 10, 6000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 4 * K_DIST; controls.maxDistance = 180 * K_DIST;
controls.maxPolarAngle = DEG(88);
controls.screenSpacePanning = true;

// ---------- sun & IBL ----------
const sun = new THREE.DirectionalLight('#ffffff', 3.0);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
const sr = Math.max(22, SPAN * 1.15);
Object.assign(sun.shadow.camera, { left: -sr, right: sr, top: sr, bottom: -sr, near: 1, far: 700 });
sun.shadow.intensity = 0.85; sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.038; sun.shadow.radius = 5; sun.shadow.blurSamples = 16;
sun.shadow.camera.updateProjectionMatrix();
const SUN_TGT = new THREE.Vector3(CX, CY, CZ);
scene.add(sun, sun.target);
let env = skyTexture();
scene.environment = env;

// ---------- post-processing: GTAO with clean transparency/hairline exclusion ----------
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: DPR > 1.4 ? 2 : 4 }));
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
gtao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.3, thickness: 0.8, scale: 1.3, samples: +(Q.get('aos') || 12), distanceFallOff: 1 });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: +(Q.get('pds') || 12) });
gtao.blendIntensity = 1;
const aoProxies = [];
{
  const origRender = gtao.render.bind(gtao);
  gtao.render = function (r, writeBuf, readBuf, dt, maskActive) {
    const hidden = [];
    scene.traverse(o => {
      if (o.visible && (o.isMesh || o.isLineSegments) && (
        o.name === 'glass' || o.name === 'stair-tread' || o.name === 'water' ||
        o.name === 'leaf-cards' || o.name === 'drape-sheer' || o.name === 'flows' ||
        o.name === 'lightwell-glass' || o.isLineSegments ||
        (o.material && o.material.opacity < 0.6)
      )) {
        o.visible = false;
        hidden.push(o);
      }
    });
    for (const p of aoProxies) if (p.userData.live?.()) p.visible = true;
    try {
      return origRender(r, writeBuf, readBuf, dt, maskActive);
    } finally {
      for (const o of hidden) o.visible = true;
      for (const p of aoProxies) p.visible = false;
    }
  };
}
if (!Q.has('noao')) composer.addPass(gtao);
composer.addPass(new OutputPass());

// ---------- gallery white-model material family ----------
const base = materials();
base.door = new THREE.MeshStandardMaterial({ color: '#f6f5f2', roughness: 0.6 });
base.drapeS = new THREE.MeshStandardMaterial({ color: '#f8f6f1', roughness: 0.92, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
base.drapeH = new THREE.MeshStandardMaterial({ color: '#d8d0c4', roughness: 0.95, side: THREE.DoubleSide });
base.leaf = leafMaterial();
base.moss = mossMaterial();
base.tree.color.set('#c9c3ba'); base.tree.roughness = 0.88;
base.sill = new THREE.MeshStandardMaterial({ color: '#efeeea', roughness: 0.82 });
base.coping = new THREE.MeshStandardMaterial({ color: '#e0dfdb', roughness: 0.55 });
base.linen = new THREE.MeshStandardMaterial({ color: '#eeeae2', roughness: 0.92 });
base.lawn = new THREE.MeshStandardMaterial({ color: '#ffffff', map: lawnTexture(), roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
base.gravel = new THREE.MeshStandardMaterial({ color: '#ffffff', map: gravelTexture(), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
base.poolFloor = new THREE.MeshStandardMaterial({ color: '#ffffff', map: poolFloorTexture(), roughness: 0.7 });
// Clean matte architectural table for flat / gallery presentation
base.ground = new THREE.MeshStandardMaterial({ color: '#efeeec', roughness: 0.96 });
base.pave = new THREE.MeshStandardMaterial({ color: '#e9e8e4', roughness: 0.72 });

const floorMats = () => {
  const M = cloneMats({
    white: base.white, floor: base.floor, furn: base.furn, frame: base.frame, cut: base.cut, glass: base.glass,
    roof: base.white, stair: base.stair, tread: base.tread, water: base.water, tree: base.tree, shrub: base.shrub,
    pave: base.pave, door: base.door, drapeS: base.drapeS, drapeH: base.drapeH, leaf: base.leaf, moss: base.moss,
    sill: base.sill, coping: base.coping, linen: base.linen, flow: base.blue, fig: base.blue,
  });
  M.cut.map = base.cut.map;
  M.flow.side = THREE.DoubleSide;
  return M;
};
const siteM = cloneMats({
  ground: base.ground, pave: base.pave, water: base.water, white: base.white, frame: base.frame, furn: base.furn,
  tree: base.tree, shrub: base.shrub, gravel: base.gravel, lawn: base.lawn, leaf: base.leaf, moss: base.moss,
  door: base.door, glass: base.glass, coping: base.coping, poolFloor: base.poolFloor,
});
for (const k of ['lawn', 'gravel', 'poolFloor']) siteM[k].map = base[k].map;
siteM.lawn.map.repeat.set(0.5, 0.5);

// ---------- build site & floors ----------
const site = buildGenericSite(data, siteM);
scene.add(site.closed, site.pit, site.common, site.veg);
site.pit.visible = false;
// explode: grade-level site pieces ride with 1F (otherwise they sit on top of the lifted B2/B1); below-grade retaining hides
const siteRetaining = site.common.children.filter(m => m.name === 'retaining');
// grade storey = the one whose finished floor is nearest to 0 (1F / G / 首层), or data.site.gradeFloor if given
const GRADE = data.site?.gradeFloor || Object.keys(data.levels).reduce((a, b) => Math.abs(data.levels[b].floor) < Math.abs(data.levels[a].floor) ? b : a);
const syncSite = () => { const y = floors[GRADE] ? floors[GRADE].offset : 0; site.common.position.y = y; site.veg.position.y = y; };

const floors = {};
const labelsByFloor = {};
for (const Lb of data.labels || []) {
  const fk = Lb.f || ORDER[0];
  (labelsByFloor[fk] = labelsByFloor[fk] || []).push(Lb);
}

const CAT_K = { public: 2850, private: 2700, leisure: 2750, service: 3300, other: 3000 };
const NL_MATS = ['white', 'floor', 'furn', 'frame', 'water', 'stair', 'tread', 'pave', 'tree', 'shrub', 'door', 'drapeS', 'drapeH', 'leaf', 'moss', 'sill', 'coping', 'linen'];

for (let i = 0; i < ORDER.length; i++) {
  const f = ORDER[i], M = floorMats();
  const nextFloor = i + 1 < ORDER.length ? data.levels[ORDER[i + 1]].floor : undefined;
  const built = buildGenericFloor(data, f, M, { nextFloor });
  scene.add(built.group, built.roof);

  // Collect stair AO proxies
  built.group.traverse(o => {
    if (o.userData?.aoProxy) {
      o.userData.live = () => floors[f].a.floor > 0.6;
      aoProxies.push(o);
    }
  });

  const bake = bakeFloor(data.floors[f], labelsByFloor[f] || []);
  for (const r of bake.rooms) if (r.name) setRoomKelvin(bake, r.id, CAT_K[r.cat] || 2900);
  const Lv = data.levels[f];
  const U = floorUniforms(bake, Lv.floor - 0.1, Lv.ceil);
  for (const k of NL_MATS) if (M[k]) injectNight(M[k], U);

  floors[f] = {
    ...built, M, bake, U, offset: 0, targetOffset: 0,
    a: { floor: 1, roof: MULTI ? 1 : 0, cap: MULTI ? 0 : 1 },
    t: { floor: 1, roof: MULTI ? 1 : 0, cap: MULTI ? 0 : 1 },
  };
  built.roof.visible = MULTI;
  built.cap.visible = !MULTI;
}

// Inject ground-floor night spill into site materials
{
  const f0 = ORDER.includes('1F') ? '1F' : ORDER[0];
  const U0 = floorUniforms(floors[f0].bake, data.levels[f0].floor - 0.8, data.levels[f0].ceil + 0.5);
  for (const k of ['ground', 'pave', 'tree', 'shrub', 'gravel', 'lawn', 'water', 'white', 'frame', 'furn', 'leaf', 'moss', 'door', 'coping', 'poolFloor']) {
    if (siteM[k]) injectNight(siteM[k], U0);
  }
}

// ---------- movable components ----------
const comps = buildComponents({ data, floors, site, siteM, scene, order: ORDER });

// ---------- 28° hairline edges ----------
const edgeMat = new THREE.LineBasicMaterial({ color: '#4d566b', transparent: true, opacity: 0.62, depthWrite: false });
const edgeSoftMat = new THREE.LineBasicMaterial({ color: '#6b7280', transparent: true, opacity: 0.34, depthWrite: false });
function addEdges(root) {
  const list = [];
  root.traverse(o => { if (o.isMesh && o.geometry && o.userData?.edge && o.geometry.attributes.position?.count) list.push(o); });
  for (const m of list) {
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 28), m.userData.edge === 'soft' ? edgeSoftMat : edgeMat);
    l.name = 'edges'; l.frustumCulled = false;
    m.add(l);
  }
}
for (const f of ORDER) { addEdges(floors[f].group); addEdges(floors[f].roof); }
addEdges(site.common);

// ---------- dynamic UI dock wiring ----------
const viewsBox = $('#viewsPrimary');
const floorBtnsBox = $('#viewsFloors');
if (viewsBox) {
  viewsBox.innerHTML = MULTI
    ? `<button data-view="overview" class="on">全景</button><button data-view="explode">分层</button><button data-view="top">顶视</button>`
    : `<button data-view="overview" class="on">全景</button><button data-view="top">顶视</button>`;
}
if (floorBtnsBox) {
  if (MULTI) {
    floorBtnsBox.innerHTML = ORDER.map(f => `<button data-view="${f}">${f}</button>`).join('');
  } else {
    floorBtnsBox.style.display = 'none';
    const sep = floorBtnsBox.previousElementSibling;
    if (sep && sep.classList.contains('sep')) sep.style.display = 'none';
  }
}
if ($('#cDoor') && !comps.doors.length) $('#cDoor').style.display = 'none';
if ($('#cCur') && !comps.curtains.length) $('#cCur').style.display = 'none';
if ($('#cLift') && !comps.hasLift) $('#cLift').style.display = 'none';
const anyComp = comps.doors.length || comps.curtains.length || comps.hasLift;
if (!anyComp && $('.dock .comps')) {
  $('.dock .comps').style.display = 'none';
  const sep = $('.dock .comps').previousElementSibling;
  if (sep && sep.classList.contains('sep')) sep.style.display = 'none';
}

// ---------- room labels ----------
const labelBox = $('#labels');
let labelEls = [], showLabels = true;
function buildLabels() {
  labelBox.innerHTML = ''; labelEls = [];
  for (const Lb of data.labels || []) {
    const fk = Lb.f || ORDER[0];
    const Lv = data.levels[fk];
    const el = document.createElement('div');
    el.className = 'tag' + (Lb.v ? ' void' : '');
    el.innerHTML = `<b>${Lb.n}</b>${Lb.e ? `<em>${Lb.e}</em>` : ''}<i></i>`;
    labelBox.appendChild(el);
    labelEls.push({ el, f: fk, p: new THREE.Vector3(Lb.p[0], (Lb.y ?? (Lv.floor + 0.12)), Lb.p[1]) });
  }
  requestAnimationFrame(() => labelEls.forEach((L, i) => setTimeout(() => L.el.classList.add('in'), 80 + i * 25)));
}
buildLabels();
const _v = new THREE.Vector3();
function placeLabels() {
  for (const L of labelEls) {
    const fl = floors[L.f];
    // In multi-storey overview/top, hide stacked interior labels so exterior reads crisp;
    // in single-floor cut, show ONLY the active floor's labels; in explode, show all floors cleanly!
    const viewAllows = !MULTI
      || curView === 'explode'
      || (ORDER.includes(curView) && L.f === curView)
      || (curView === 'top' && L.f === ORDER[ORDER.length - 1]);
    if (!showLabels || !viewAllows || (fl && fl.a.floor < 0.4)) { L.el.style.display = 'none'; continue; }
    _v.set(L.p.x, L.p.y + (fl?.offset || 0), L.p.z).project(camera);
    if (_v.z > 1) { L.el.style.display = 'none'; continue; }
    L.el.style.display = '';
    L.el.style.transform = `translate(${((_v.x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - _v.y) / 2 * innerHeight).toFixed(1)}px)`;
  }
}

// ---------- camera views (auto-framed from bounds, overridable by data.views) ----------
const VIEWS = {
  overview: { tgt: [CX, CY, CZ], h: SPAN * 1.18, az: 36, el: 40 },
  top: { tgt: [CX, by0, CZ], h: SPAN * 1.24, az: 0, el: 89.6 },
  explode: { tgt: [CX, CY + ORDER.length * 1.8, CZ], h: SPAN * 1.48, az: 38, el: 34 },
  ...(data.views || {}),
};
for (const f of ORDER) {
  if (!VIEWS[f]) VIEWS[f] = { tgt: [CX, data.levels[f].floor + 1.1, CZ], h: SPAN * 1.05, az: 36, el: 42 };
}
if (Q.has('cam')) {
  const [x, y, z, h, az, el] = Q.get('cam').split(',').map(Number);
  VIEWS.custom = { tgt: [x, y, z], h, az, el };
}

const rig = { on: false, t: 0, dur: 1.4, a: null, b: null };
const sph = () => {
  const o = camera.position.clone().sub(controls.target), d = o.length();
  return { tgt: controls.target.toArray(), dist: d, az: THREE.MathUtils.radToDeg(Math.atan2(o.x, o.z)), el: THREE.MathUtils.radToDeg(Math.asin(Math.max(-1, Math.min(1, o.y / d)))) };
};
const toSph = v => ({ tgt: v.tgt, dist: v.dist || v.h * K_DIST, az: v.az, el: v.el });
function place(v) {
  v = toSph(v);
  const az = DEG(v.az), el = DEG(v.el);
  controls.target.set(...v.tgt);
  camera.position.set(v.tgt[0] + Math.sin(az) * Math.cos(el) * v.dist, v.tgt[1] + Math.sin(el) * v.dist, v.tgt[2] + Math.cos(az) * Math.cos(el) * v.dist);
  camera.up.set(0, 1, 0);
  if (v.el > 89) camera.up.set(0, 0, -1);
  camera.lookAt(controls.target);
}
function fly(v, dur = 1.4) {
  rig.a = sph(); rig.b = toSph(v);
  let d = rig.b.az - rig.a.az; d = ((d + 540) % 360) - 180; rig.b.az = rig.a.az + d;
  rig.t = 0; rig.dur = dur; rig.on = true; controls.enabled = false;
}
function stepRig(dt) {
  if (!rig.on) return false;
  rig.t += dt;
  const k0 = Math.min(1, rig.t / rig.dur);
  const k = k0 < 0.5 ? 4 * k0 * k0 * k0 : 1 - Math.pow(-2 * k0 + 2, 3) / 2;
  const L = (x, y) => x + (y - x) * k;
  place({ tgt: rig.a.tgt.map((x, i) => L(x, rig.b.tgt[i])), dist: Math.exp(L(Math.log(rig.a.dist), Math.log(rig.b.dist))), az: L(rig.a.az, rig.b.az), el: L(rig.a.el, rig.b.el) });
  if (k0 >= 1) { rig.on = false; controls.enabled = true; }
  return true;
}

// ---------- view mode switching ----------
let curView = 'overview';
function applyViewMode(v, instant = false) {
  curView = v;
  document.querySelectorAll('[data-view]').forEach(x => x.classList.toggle('on', x.dataset.view === v));
  if (MULTI) {
    const idx = ORDER.indexOf(v);
    const minSlab = Math.min(...ORDER.map(k => data.levels[k].slab0 ?? data.levels[k].floor));
    const liftBase = Math.max(0, -minSlab + 0.25); // lift B2/B1 cleanly above ground plane during explode!
    const isSub = idx >= 0 && data.levels[v].floor < -0.1;
    const solid = isSub || v === 'explode';                 // explode / basement cut: plain ground, no court openings
    site.closed.visible = !solid; site.pit.visible = solid;
    // basement cut: drop the solid ground below the lowest slab so voids / double-height spaces read through
    site.pit.position.y = isSub ? (minSlab - 0.05) - (data.site?.groundY ?? -0.15) : 0;
    site.common.visible = !isSub;
    site.veg.visible = !isSub;
    for (const m of siteRetaining) m.visible = v !== 'explode';
    ORDER.forEach((f, i) => {
      const fl = floors[f];
      if (v === 'explode') { fl.targetOffset = liftBase + i * 3.8; fl.t = { floor: 1, roof: 0, cap: 1 }; }
      else if (idx >= 0) { fl.targetOffset = 0; fl.t = { floor: i <= idx ? 1 : 0, roof: 0, cap: i === idx ? 1 : 0 }; }
      else { fl.targetOffset = 0; fl.t = { floor: 1, roof: v === 'top' ? 0 : 1, cap: v === 'top' ? 1 : 0 }; }
      if (instant) {
        fl.offset = fl.targetOffset;
        fl.group.position.y = fl.offset;
        fl.roof.position.y = fl.offset;
        fl.a = { ...fl.t };
        fl.group.visible = fl.a.floor > 0.01;
        fl.roof.visible = fl.a.roof > 0.01;
        fl.cap.visible = fl.a.cap > 0.01;
      }
    });
    if (instant) syncSite();
  }
  // plan-cut views: hide the active floor's flight above its cut line (as drawn in the CAD floor plan)
  if (MULTI) ORDER.forEach((f, i) => { floors[f].group.traverse(o => { if (o.name === 'stair-upper') o.visible = !(ORDER.indexOf(v) === i); }); });
  const camTarget = (instant && Q.has('cam') && Q.has('view')) ? VIEWS.custom : (VIEWS[v] || VIEWS.overview);   // ?view=…&cam=… close-ups
  if (instant) place(camTarget); else fly(camTarget, 1.3);
  markShadows(); needs = true;
}

// ---------- day / night look ----------
const LOOK = {
  day: { sunAz: 146, sunEl: 44, sun: C('#fffefc'), sunI: 3.0, zen: C('#e4e7eb'), hor: C('#f0f0ef'), gnd: C('#d5d5d3'), envK: 0.85, bg: C('#f0f0ef'), exp: 0.96, edge: C('#4d566b') },
  night: { sunAz: 140, sunEl: 48, sun: C('#a9b8d8'), sunI: 0.18, zen: C('#4a5366'), hor: C('#3f4552'), gnd: C('#373b44'), envK: 1.28, bg: C('#363b45'), exp: 0.98, edge: C('#9aa3b6') },
};
let night = 0, look = 0, lookT = 0, lookFrom = 0, lookStart = 0;
let sceneIdx = 0, curScene = SCENES[0];
const allBakes = ORDER.map(f => floors[f].bake);
const allGlassMats = [...ORDER.map(f => floors[f].M.glass), siteM.glass];
const lightWellGlass = createLightWellGlass(floors, data, ORDER);

function syncLookButtons() {
  document.querySelectorAll('[data-look]').forEach(btn => btn.classList.toggle('on', +btn.dataset.look === lookT));
}
function applyLook(k) {
  const a = LOOK.day, b = LOOK.night, L = (x, y) => x + (y - x) * k, CL = (x, y) => x.clone().lerp(y, k);
  const az = DEG(L(a.sunAz, b.sunAz)), el = DEG(L(a.sunEl, b.sunEl));
  sun.position.copy(SUN_TGT).add(new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(260));
  sun.target.position.copy(SUN_TGT);
  sun.color.copy(CL(a.sun, b.sun)); sun.intensity = L(a.sunI, b.sunI);
  // Re-create DataTexture so Three.js r172 PMREM actually re-filters the sky IBL on look transitions
  const nextEnv = paintSky(skyTexture(), { zenith: CL(a.zen, b.zen), horizon: CL(a.hor, b.hor), ground: CL(a.gnd, b.gnd), k: L(a.envK, b.envK) });
  const oldEnv = env; env = nextEnv; scene.environment = env; if (oldEnv) oldEnv.dispose();
  scene.background.copy(CL(a.bg, b.bg));
  // Keep ground high-albedo at night so it takes the cool slate sky cleanly instead of double-darkening
  siteM.ground.color.copy(CL(C('#efeeec'), C('#b8bec9')));
  siteM.ground.emissive.set('#2c303a');
  siteM.ground.emissiveIntensity = k * 0.16;
  edgeMat.color.copy(CL(a.edge, b.edge));
  edgeMat.opacity = 0.62 * (1 - 0.62 * k);
  edgeSoftMat.opacity = 0.34 * (1 - 0.62 * k);
  renderer.toneMappingExposure = L(a.exp, b.exp);
  night = k;
  const shade = comps.shading?.() ?? 0;
  applyScene(curScene, allBakes, allGlassMats, night, shade);
  lightWellGlass.update(0, night, curScene.k, shade);
  comps.setNight(night);
  markShadows();
  document.body.classList.toggle('night', k > 0.5);
  syncLookButtons();
  needs = true;
}
function setLook(n, instant = false) {
  lookT = n ? 1 : 0;
  if (instant) { look = lookT; applyLook(look); return; }
  lookFrom = look; lookStart = performance.now();
  syncLookButtons();
}
function stepLook() {
  if (Math.abs(look - lookT) < 0.001) { look = lookT; return false; }
  const t = Math.min(1, (performance.now() - lookStart) / 1100);
  look = lookFrom + (lookT - lookFrom) * (t * t * (3 - 2 * t));
  if (t >= 1) look = lookT;
  applyLook(look);
  return t < 1;
}
function setScene(i) {
  sceneIdx = (i + SCENES.length) % SCENES.length;
  curScene = SCENES[sceneIdx];
  const shade = comps.shading?.() ?? 0;
  applyScene(curScene, allBakes, allGlassMats, night, shade);
  lightWellGlass.update(0, night, curScene.k, shade);
  document.querySelectorAll('[data-scene]').forEach(b => b.classList.toggle('on', +b.dataset.scene === sceneIdx));
  needs = true;
}

$('#scenes').innerHTML = SCENES.map((sc, i) => `<button data-scene="${i}"${i === 0 ? ' class="on"' : ''}>${sc.name}</button>`).join('');
$('#scenes').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
  if (lookT < 0.5) setLook(1, true);
  setScene(+b.dataset.scene);
}));

// ---------- UI & keyboard ----------
let needs = true, idleUntil = 0;
function syncCompButtons() {
  if ($('#cDoor')) { const o = comps.doorsOpen > 0.5; $('#cDoor').textContent = '门 · ' + (o ? '开' : '关'); $('#cDoor').classList.toggle('on', o); }
  if ($('#cCur')) { const o = comps.curtainsOpen > 0.5; $('#cCur').textContent = '窗帘 · ' + (o ? '开' : '关'); $('#cCur').classList.toggle('on', o); }
  if ($('#cLift') && comps.hasLift) { $('#cLift').textContent = '电梯 · ' + comps.liftFloor; }
}
$('#cDoor')?.addEventListener('click', () => { comps.setDoors(comps.doorsOpen > 0.5 ? 0 : 1); syncCompButtons(); needs = true; });
$('#cCur')?.addEventListener('click', () => { comps.setCurtains(comps.curtainsOpen > 0.5 ? 0 : 1); syncCompButtons(); needs = true; });
$('#cLift')?.addEventListener('click', () => { comps.cycleLift(); syncCompButtons(); needs = true; });
$('#lbl')?.addEventListener('click', () => { showLabels = !showLabels; $('#lbl').classList.toggle('on', showLabels); placeLabels(); needs = true; });
document.querySelectorAll('[data-look]').forEach(b => b.addEventListener('click', () => setLook(+b.dataset.look)));
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => applyViewMode(b.dataset.view)));

addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); setLook(lookT > 0.5 ? 0 : 1); }
  else if (k === 'l') { if (lookT < 0.5) setLook(1, true); setScene(sceneIdx + 1); }
  else if (k === 'b') { showLabels = !showLabels; $('#lbl')?.classList.toggle('on', showLabels); placeLabels(); }
  else if (k === 'd' && comps.doors.length) { comps.setDoors(comps.doorsOpen > 0.5 ? 0 : 1); syncCompButtons(); needs = true; }
  else if (k === 'c' && comps.curtains.length) { comps.setCurtains(comps.curtainsOpen > 0.5 ? 0 : 1); syncCompButtons(); needs = true; }
  else if (k === 'v' && comps.hasLift) { comps.cycleLift(); syncCompButtons(); needs = true; }
  else if (k === 'h') document.body.classList.toggle('clean');
  else if (k === '0') applyViewMode('overview');
  else if (k === 't') applyViewMode('top');
  else if (k === 'e' && MULTI) applyViewMode('explode');
  else if (MULTI && k >= '1' && k <= String(ORDER.length)) applyViewMode(ORDER[+k - 1]);
});

controls.addEventListener('change', () => { needs = true; idleUntil = performance.now() + 800; });

// ---------- boot ----------
const initView = Q.get('view') || (Q.has('cam') ? 'custom' : 'overview');
applyViewMode(initView, true);
comps.setDoors(Q.get('doors') === '1' ? 1 : 0, true);
comps.setCurtains(Q.has('curtains') ? +Q.get('curtains') : 0.85, true);
syncCompButtons();
const qLook = Q.get('look');
const startNight = qLook === '1' || qLook === 'night';
setLook(startNight ? 1 : 0, true);
const qScene = Q.get('scene');
if (qScene) {
  const idx = SCENES.findIndex(s => s.id === qScene);
  setScene(idx >= 0 ? idx : (+qScene || 0));
}
if (Q.get('labels') === '0') { showLabels = false; $('#lbl')?.classList.remove('on'); }
composer.setSize(innerWidth, innerHeight);
controls.update();

// Update compass needle
const needle = $('#needle');
function updateCompass() {
  if (!needle) return;
  const az = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
  needle.style.transform = `rotate(${(-THREE.MathUtils.radToDeg(az)).toFixed(1)}deg)`;
}

function stepFloors(dt) {
  let moving = false;
  for (const f of ORDER) {
    const fl = floors[f];
    if (Math.abs(fl.offset - fl.targetOffset) > 0.002) {
      fl.offset += (fl.targetOffset - fl.offset) * Math.min(1, dt * 6);
      fl.group.position.y = fl.offset;
      fl.roof.position.y = fl.offset;
      moving = true;
    }
    for (const k of ['floor', 'roof', 'cap']) {
      if (Math.abs(fl.a[k] - fl.t[k]) > 0.005) {
        fl.a[k] += (fl.t[k] - fl.a[k]) * Math.min(1, dt * 7);
        moving = true;
      } else fl.a[k] = fl.t[k];
    }
    fl.group.visible = fl.a.floor > 0.01;
    fl.roof.visible = fl.a.roof > 0.01;
    fl.cap.visible = fl.a.cap > 0.01;
  }
  syncSite();
  return moving;
}

function renderOnce(dt = 1 / 60) {
  let moving = stepLook();
  if (stepRig(dt)) moving = true;
  // floors sliding / fading, doors, curtains and the lift all change what casts shadows: keep the shadow map live while
  // they move and refresh it once more when they settle (it is otherwise frozen: shadowMap.autoUpdate = false)
  if (stepFloors(dt)) { moving = true; shadowDirty = Math.max(shadowDirty, 2); }
  if (comps.step(dt)) {
    moving = true; shadowDirty = Math.max(shadowDirty, 2);
    if (night > 0.01) applyScene(curScene, allBakes, allGlassMats, night, comps.shading?.() ?? 0);
  }
  if (lightWellGlass.update(dt, night, curScene.k, comps.shading?.() ?? 0)) moving = true;
  if (controls.update()) moving = true;
  if (shadowDirty > 0) { renderer.shadowMap.needsUpdate = true; shadowDirty--; needs = true; }
  if (moving) { needs = true; idleUntil = performance.now() + 450; }
  if (needs || performance.now() < idleUntil) {
    composer.render();
    placeLabels();
    updateCompass();
    needs = false;
  }
}

window.__w = {
  settle() {
    rig.on = false; controls.enabled = true;
    applyViewMode(curView, true);
    comps.setDoors(comps.doorsOpen, true);
    comps.setCurtains(comps.curtainsOpen, true);
    applyLook(lookT);
    markShadows(); needs = true;
  },
  kick() { markShadows(); needs = true; },
  frame: renderOnce,
  setView: (v, inst = true) => applyViewMode(v, inst),
  setLook: (n, inst = true) => setLook(n, inst),
  setScene,
  counts: () => comps.counts(),
};
document.body.classList.add('ready');
window.__ready = true;

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  gtao.setSize(innerWidth, innerHeight); needs = true;
});

let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  renderOnce(Math.min(0.05, (now - last) / 1000));
  last = now;
}
requestAnimationFrame(loop);
