// Equirectangular sky for image-based light (shared by the raster renderer and the path tracer).
import * as THREE from 'three';

export function skyTexture(W = 256, H = 128) {
  const data = new Float32Array(W * H * 4);
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  return tex;
}
// zenith / horizon / ground are linear colours (THREE.Color), k scales everything
export function paintSky(tex, { zenith, horizon, ground, k = 1 }) {
  const { width: W, height: H, data } = tex.image;
  const c = new THREE.Color();
  for (let j = 0; j < H; j++) {
    const el = (0.5 - (j + 0.5) / H) * Math.PI;                 // +π/2 top … −π/2 bottom
    if (el >= 0) c.copy(horizon).lerp(zenith, Math.pow(Math.sin(el), 0.6));
    else c.copy(horizon).lerp(ground, Math.min(1, -el * 6));
    for (let i = 0; i < W; i++) { const o = (j * W + i) * 4; data[o] = c.r * k; data[o + 1] = c.g * k; data[o + 2] = c.b * k; data[o + 3] = 1; }
  }
  tex.needsUpdate = true;
  tex.needsPMREMUpdate = true;                                // note: Three.js r172 caches PMREM by texture instance; pass a fresh skyTexture() on look change
  return tex;
}

// Terrazzo-like speckle for the ground and plinths (sRGB canvas texture)
export function speckleTexture(base = '#ebe8e3', n = 1024, density = 0.012, seed = 5) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, n, n);
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const count = Math.round(n * n * density);
  for (let i = 0; i < count; i++) {
    const x = r() * n, y = r() * n, rad = r() < 0.92 ? 0.5 + r() * 0.9 : 1.4 + r() * 1.6, v = 150 + r() * 70;
    g.fillStyle = `rgba(${v},${v},${v - 1},${0.35 + r() * 0.45})`;
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

// Print-like Klein-blue halftone (riso feel): offset-row dot grid, dots vary in size and sit slightly off register,
// plus a fine ink grain. Tileable. One tile = `cells` dots across; map it in metres via texture.repeat.
export function halftoneTexture({ ink = '#002FA7', paper = '#f4f4f2', cells = 12, px = 44, cover = 0.4, seed = 9 } = {}) {
  const n = cells * px, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  g.fillStyle = paper; g.fillRect(0, 0, n, n);
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const R0 = px * Math.sqrt(cover / Math.PI);
  g.fillStyle = ink;
  const dot = (x, y, rad) => { for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { g.beginPath(); g.arc(x + ox, y + oy, rad, 0, Math.PI * 2); g.fill(); } };
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const x = (i + 0.5 + (j % 2) * 0.5) * px + (r() - 0.5) * px * 0.08, y = (j + 0.5) * px + (r() - 0.5) * px * 0.08;
    g.globalAlpha = 0.82 + r() * 0.18;
    dot(x, y, R0 * (0.82 + r() * 0.36));
  }
  // ink grain: tiny specks of ink in the paper and paper in the ink
  const count = Math.round(n * n * 0.004);
  for (let k = 0; k < count; k++) {
    g.globalAlpha = 0.35 + r() * 0.4; g.fillStyle = r() < 0.6 ? ink : paper;
    g.beginPath(); g.arc(r() * n, r() * n, 0.6 + r() * 1.1, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

// ---------- Step 5 · Static Craft #4: restrained site micro-textures (tileable sRGB canvases) ----------
const rngOf = seed => { let s = seed; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; };
const canvasTex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
// soft-wrap a dot so the tile stays seamless
const dotW = (g, n, x, y, rad) => { for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { const X = x + ox, Y = y + oy; if (X < -rad || Y < -rad || X > n + rad || Y > n + rad) continue; g.beginPath(); g.arc(X, Y, rad, 0, Math.PI * 2); g.fill(); } };

// muted Morandi sage-grey architectural lawn mat: ultra-fine flocked stipple, a whisper of low-frequency mottling
export function lawnTexture({ base = '#cfd6c9', n = 1024, seed = 41 } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), r = rngOf(seed);
  g.fillStyle = base; g.fillRect(0, 0, n, n);
  // broad soft mottling (very low contrast)
  for (let i = 0; i < 70; i++) { g.fillStyle = r() < 0.5 ? 'rgba(196,205,190,0.10)' : 'rgba(220,226,216,0.10)'; dotW(g, n, r() * n, r() * n, 40 + r() * 120); }
  // flocked fibres: tiny short strokes, lighter + darker sage, no saturation
  for (let i = 0, N = n * n * 0.05; i < N; i++) {
    const x = r() * n, y = r() * n, a = r() * Math.PI, l = 0.8 + r() * 1.8, v = r();
    g.strokeStyle = v < 0.5 ? `rgba(178,189,172,${0.22 + r() * 0.25})` : `rgba(226,231,222,${0.25 + r() * 0.3})`;
    g.lineWidth = 0.6 + r() * 0.5;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  // fine mineral stipple
  for (let i = 0, N = n * n * 0.006; i < N; i++) { const v = 170 + r() * 60; g.fillStyle = `rgba(${v - 6},${v},${v - 8},${0.25 + r() * 0.3})`; dotW(g, n, r() * n, r() * n, 0.5 + r() * 0.7); }
  return canvasTex(c);
}

// fine light-grey architectural gravel: dense small aggregate, slight warm/cool scatter, faint contact shade
export function gravelTexture({ base = '#e1e1dd', n = 1024, seed = 57 } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), r = rngOf(seed);
  g.fillStyle = base; g.fillRect(0, 0, n, n);
  for (let i = 0, N = n * n * 0.028; i < N; i++) {
    const x = r() * n, y = r() * n, rad = 0.9 + r() * 1.6, v = 196 + r() * 52, w = (r() - 0.5) * 6;
    g.fillStyle = `rgba(${(v - 34) | 0},${(v - 34) | 0},${(v - 36) | 0},0.22)`; dotW(g, n, x + 0.5, y + 0.7, rad);   // contact shade
    g.fillStyle = `rgba(${(v + w) | 0},${v | 0},${(v - w - 2) | 0},${0.55 + r() * 0.4})`; dotW(g, n, x, y, rad);
  }
  for (let i = 0, N = n * n * 0.004; i < N; i++) { const v = 150 + r() * 40; g.fillStyle = `rgba(${v},${v},${v - 2},${0.35 + r() * 0.3})`; dotW(g, n, r() * n, r() * n, 0.6 + r() * 0.8); }
  return canvasTex(c);
}

// pale slate-blue-grey stone pool floor: 2×2 tiles per canvas, hairline joints, faint honed variation
export function poolFloorTexture({ base = '#c4cfd4', joint = '#b2bec4', n = 512, seed = 73 } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), r = rngOf(seed), h = n / 2;
  g.fillStyle = base; g.fillRect(0, 0, n, n);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const v = (r() - 0.5) * 8; g.fillStyle = `rgba(${196 + v | 0},${207 + v | 0},${212 + v | 0},0.35)`; g.fillRect(i * h, j * h, h, h); }
  for (let i = 0, N = n * n * 0.01; i < N; i++) { const v = 180 + r() * 50; g.fillStyle = `rgba(${v - 8},${v},${v + 3},${0.18 + r() * 0.2})`; g.fillRect(r() * n, r() * n, 1, 1); }
  g.strokeStyle = joint; g.lineWidth = 2;
  for (const p of [1, h + 1]) { g.beginPath(); g.moveTo(p, 0); g.lineTo(p, n); g.stroke(); g.beginPath(); g.moveTo(0, p); g.lineTo(n, p); g.stroke(); }
  return canvasTex(c);
}
