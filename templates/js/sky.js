// Time of day → lighting. Keyframes are hand-tuned; values are interpolated (colours in linear space).
import * as THREE from 'three';

// az: degrees clockwise from north (north = -z, east = +x); el: elevation in degrees
const K = [
  { t: 5.5, az: 88, el: -6, sun: '#ff9a6a', sunI: 0.0, sky: '#7d8aa3', gnd: '#5a5552', hemiI: 0.3, env: 0.16, bgTop: '#5b6378', bgBot: '#a99f9f', inside: 0.85, land: 0.7, exp: 1.0 },
  { t: 6.6, az: 100, el: 4, sun: '#ffa775', sunI: 1.5, sky: '#a9b4c6', gnd: '#8a7f76', hemiI: 0.4, env: 0.24, bgTop: '#9aa3b3', bgBot: '#e6d3c6', inside: 0.35, land: 0.2, exp: 1.0 },
  { t: 8.5, az: 118, el: 24, sun: '#ffe7c9', sunI: 2.3, sky: '#d5dde6', gnd: '#b1a89c', hemiI: 0.5, env: 0.34, bgTop: '#c9cdd1', bgBot: '#efe9e1', inside: 0.0, land: 0.0, exp: 1.0 },
  { t: 12.0, az: 192, el: 50, sun: '#fff7ec', sunI: 2.5, sky: '#dfe5ea', gnd: '#bdb3a6', hemiI: 0.55, env: 0.38, bgTop: '#d3d4d2', bgBot: '#f3f0ea', inside: 0.0, land: 0.0, exp: 1.0 },
  { t: 15.0, az: 222, el: 36, sun: '#fff0dc', sunI: 2.5, sky: '#dbe0e4', gnd: '#bcb0a2', hemiI: 0.52, env: 0.36, bgTop: '#d1d0cc', bgBot: '#f1ece4', inside: 0.0, land: 0.0, exp: 1.0 },
  { t: 16.6, az: 238, el: 21, sun: '#ffdfb6', sunI: 2.6, sky: '#c9d2de', gnd: '#b0a08f', hemiI: 0.46, env: 0.32, bgTop: '#c8c6c4', bgBot: '#f0e3d6', inside: 0.04, land: 0.0, exp: 1.0 },
  { t: 17.5, az: 248, el: 10, sun: '#ffbe80', sunI: 2.6, sky: '#aeb8cc', gnd: '#9a8676', hemiI: 0.38, env: 0.26, bgTop: '#b3aeb1', bgBot: '#ebd3bd', inside: 0.3, land: 0.0, exp: 1.0 },
  { t: 18.2, az: 256, el: 3.5, sun: '#ff9858', sunI: 1.8, sky: '#8f9ab5', gnd: '#7c6c61', hemiI: 0.32, env: 0.22, bgTop: '#8a8a9a', bgBot: '#d9b59d', inside: 0.72, land: 0.3, exp: 1.02 },
  { t: 18.8, az: 262, el: -1.5, sun: '#ff8552', sunI: 0.28, sky: '#7f88a6', gnd: '#6a5e57', hemiI: 0.3, env: 0.2, bgTop: '#5f6680', bgBot: '#b89a8c', inside: 0.95, land: 0.75, exp: 1.05 },
  { t: 19.6, az: 150, el: 32, sun: '#a8bce0', sunI: 0.12, sky: '#56627f', gnd: '#3e3b3c', hemiI: 0.22, env: 0.12, bgTop: '#353c50', bgBot: '#4a4f5f', inside: 1.0, land: 1.0, exp: 1.08 },
  { t: 22.0, az: 140, el: 42, sun: '#9fb3d9', sunI: 0.19, sky: '#3f4a63', gnd: '#2c2a2b', hemiI: 0.17, env: 0.09, bgTop: '#1f2431', bgBot: '#2f3441', inside: 0.95, land: 1.0, exp: 1.1 },
  { t: 24.0, az: 130, el: 46, sun: '#9fb3d9', sunI: 0.19, sky: '#384259', gnd: '#262425', hemiI: 0.15, env: 0.08, bgTop: '#1a1e29', bgBot: '#2a2e3a', inside: 0.55, land: 0.9, exp: 1.1 },
];
const C = {};
const col = h => C[h] || (C[h] = new THREE.Color(h));
const lerp = (a, b, k) => a + (b - a) * k;
const out = { sunDir: new THREE.Vector3(), sun: new THREE.Color(), sky: new THREE.Color(), gnd: new THREE.Color(), bgTop: new THREE.Color(), bgBot: new THREE.Color() };

export function sampleSky(t) {
  t = Math.min(K[K.length - 1].t, Math.max(K[0].t, t));
  let i = 0; while (i < K.length - 2 && t > K[i + 1].t) i++;
  const a = K[i], b = K[i + 1], k0 = (t - a.t) / (b.t - a.t), k = k0 * k0 * (3 - 2 * k0);
  // Direction: interpolate az/el; across the sun→moon switch, swing through the zenith side quickly
  const az = THREE.MathUtils.degToRad(lerp(a.az, b.az, k)), el = THREE.MathUtils.degToRad(Math.max(2.5, lerp(a.el, b.el, k)));
  out.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  for (const key of ['sun', 'sky', 'gnd', 'bgTop', 'bgBot']) out[key].copy(col(a[key])).lerp(col(b[key]), k);
  for (const key of ['sunI', 'hemiI', 'env', 'inside', 'land', 'exp']) out[key] = lerp(a[key], b[key], k);
  out.t = t;
  return out;
}

export function timeLabel(t) {
  const h = Math.floor(t) % 24, m = Math.floor((t - Math.floor(t)) * 60);
  const phase = t < 6.4 ? '拂晓' : t < 8.5 ? '清晨' : t < 11.2 ? '上午' : t < 13.2 ? '正午' : t < 16.6 ? '午后' : t < 18.4 ? '黄昏' : t < 19.6 ? '薄暮' : t < 22.5 ? '入夜' : '深夜';
  return { clock: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, phase };
}
