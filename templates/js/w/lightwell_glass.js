// =====================================================================================================
// lightwell_glass.js — Luminous Light-Well Glass Veil & Floor Coping Rim
// Applied generically to every full-height glazing span in data.floors[f].glass:
//   - Crystal-clear feathery transparent centre (zero muddy flat-orange wash)
//   - Crisp glowing bottom slab edge & top lintel light-catch
//   - Delicate vertical mullion shimmer & corner edge luminance
//   - Soft breathing floor coping halo along the glass line
// =====================================================================================================
import * as THREE from 'three';
import { kelvin } from './nightlight.js';

const VS_E = `attribute vec4 aE; varying vec4 vE; varying vec3 vP;
void main() { vE = aE; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// Light-well glass veil shader (translucent luminous centre + glowing slab edges & mullions)
const VEIL_FS = `uniform vec3 uCol; uniform float uI; uniform float uT;
varying vec4 vE; varying vec3 vP;
void main() {
  if (uI < 0.002) discard;
  float s = vE.x, L = vE.y, h = vE.z, H = vE.w, v = clamp(h / max(0.01, H), 0.0, 1.0);
  float bot = exp(-h / 0.24);                                      // luminous line at floor slab edge
  float top = exp(-(H - h) / 0.34);                                // crisp light-catch along lintel/head
  float nm = max(1.0, floor(L / 2.2 + 0.5)), sp = L / nm;
  float dm = abs(fract(s / sp + 0.5) - 0.5) * sp;                  // distance to nearest glass mullion (m)
  float mull = exp(-dm * dm / 0.0016) * (0.28 + 0.20 * v) + exp(-dm / 0.42) * 0.03;
  float dc = min(s, L - s);
  float corner = exp(-dc / 0.18) * 0.45 + exp(-dc / 0.85) * 0.08;
  float veil = mix(0.045, 0.085, v);                               // crystal-clear feathery centre
  float breath = 0.92 + 0.08 * sin(uT * 0.55) + 0.03 * sin(uT * 0.35 + v * 3.1 - s * 0.24);
  float a = (veil + 0.78 * bot + 0.54 * top + mull + corner) * breath;
  gl_FragColor = vec4(uCol * a * uI, 1.0);
}`;

// Subtle glowing floor coping ribbon right along the base of the glazing
const RIM_FS = `uniform vec3 uCol; uniform float uI; uniform float uT;
varying vec4 vE; varying vec3 vP;
void main() {
  if (uI < 0.002) discard;
  float d = vE.x;
  float rib = exp(-d / 0.025) * 0.95 + exp(-d / 0.18) * 0.22;
  float a = rib * (0.94 + 0.06 * sin(uT * 0.55));
  gl_FragColor = vec4(uCol * a * uI, 1.0);
}`;

function buildQuads(entries) {
  const pos = [], aE = [];
  for (const { P, E } of entries) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...P[i]);
      aE.push(...E[i]);
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aE', new THREE.Float32BufferAttribute(aE, 4));
  g.computeBoundingSphere();
  return g;
}

export function createLightWellGlass(floors, data, order) {
  const U = {
    uCol: { value: kelvin(2950) },
    uI: { value: 0 },
    uT: { value: 0 },
  };
  const matOpts = {
    transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  };
  const veilMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS_E, fragmentShader: VEIL_FS, ...matOpts });
  const rimMat  = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS_E, fragmentShader: RIM_FS, ...matOpts });

  const meshes = [];
  for (const f of order) {
    const F = data.floors[f], lv = data.levels[f], fl = floors[f];
    if (!F || !lv || !fl) continue;
    const y0 = lv.floor, y1 = lv.ceil - 0.04, H = Math.max(0.5, y1 - y0);
    const veilQuads = [], rimQuads = [];
    const winSet = new Set((F.windows || []).map(w => `${w.a[0]},${w.a[1]},${w.b[0]},${w.b[1]}`));

    for (const seg of F.glass || []) {
      if (!Array.isArray(seg) || seg.length < 4) continue;
      if (winSet.has(`${seg[0]},${seg[1]},${seg[2]},${seg[3]}`)) continue;
      const [ax, az, bx, bz] = seg;
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.35) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L;
      const nx = -dz, nz = dx;
      // Slightly offset veil pane hugging the glass plane
      const e = 0.025;
      const A = [ax + nx * e, az + nz * e], B = [bx + nx * e, bz + nz * e];
      veilQuads.push({
        P: [[A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]]],
        E: [[0, L, 0, H], [L, L, 0, H], [L, L, H, H], [0, L, H, H]],
      });
      // Floor coping halo ribbon extending 0.46 m on both sides of the glazing track
      const wR = 0.46, yr = y0 + 0.015;
      for (const sgn of [-1, 1]) {
        rimQuads.push({
          P: [
            [ax, yr, az], [bx, yr, bz],
            [bx + nx * sgn * wR, yr, bz + nz * sgn * wR],
            [ax + nx * sgn * wR, yr, az + nz * sgn * wR],
          ],
          E: [[0, 0, 0, 0], [0, 0, 0, 0], [wR, 0, 0, 0], [wR, 0, 0, 0]],
        });
      }
    }

    const vg = buildQuads(veilQuads);
    if (vg) {
      const m = new THREE.Mesh(vg, veilMat);
      m.name = 'lightwell-glass'; m.renderOrder = 3; m.frustumCulled = false;
      fl.group.add(m); meshes.push(m);
    }
    const rg = buildQuads(rimQuads);
    if (rg) {
      const m = new THREE.Mesh(rg, rimMat);
      m.name = 'lightwell-glass'; m.renderOrder = 4; m.frustumCulled = false;
      fl.group.add(m); meshes.push(m);
    }
  }

  function update(dt, night, K = 2950, shade = 0) {
    U.uT.value += dt;
    kelvin(K, U.uCol.value);
    // Luminous light-well glazing presence in night mode, softly modulated by window treatments
    const target = night > 0.01 ? night * 0.72 * (1 - 0.42 * shade) : 0;
    U.uI.value = target;
    for (const m of meshes) m.visible = target > 0.002;
    return meshes.length > 0 && target > 0.002;
  }

  return { update, meshes };
}
