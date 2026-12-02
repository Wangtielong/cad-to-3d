// Shared CAD layer → role mapping (used by cad_check.mjs and doors_from_cad.mjs).
// Defaults match common Chinese / English layer names. Override per project in data/cal.json:
//   "roles": { "wall": ["CLR8", "/^A-WALL/i"], "door": [...], "window": [...], "furniture": [...], ... }
// Exact names, or /regex/flags. A role listed in cal.json REPLACES its default pattern.
// Drawings that put everything on layer 0 are split by colour by extract_dxf_layers.py into "0@ACI<n>" layers;
// map those here (open debug/layers_<F>.png from plot_layers.py to see which colour is what).
import fs from 'fs';
import path from 'path';

export const DEFAULT_ROLES = {
  wall: /墙|WALL|柱|COLU/i, window: /窗(?!帘)|WIN|GLAZ|幕墙/i, door: /门|DOOR/i, stair: /楼梯|梯|STAIR/i,
  furniture: /家具|洁具|卫浴|厨具|物品|FURN|SANI|FIXT|EQPM/i, plant: /绿植|景观|植物|PLANT|TREE|LAND|LAWN|草/i,
};
export const EXCLUDE = /填充|HATCH|FILL|PATT|DIM|标注|文字|TEXT|AXIS|轴|窗帘|CURT|完成面|DEFPOINTS|灯|LIGHT|索引/i;

const match = (s, name) => {
  if (s.startsWith('/') && s.lastIndexOf('/') > 0) return new RegExp(s.slice(1, s.lastIndexOf('/')), s.slice(s.lastIndexOf('/') + 1)).test(name);
  return s === name;
};
export function makeRoleOf(spec = {}) {
  return name => {
    const out = [];
    for (const [role, def] of Object.entries(DEFAULT_ROLES)) {
      const s = spec[role];
      if (s) { if (s.some(p => match(p, name))) out.push(role); }
      else if (def.test(name) && !EXCLUDE.test(name)) out.push(role);
    }
    if (out.includes('window') && out.includes('door')) out.splice(out.indexOf('door'), 1);   // 门窗 layer → window runs
    return out;
  };
}
// cal.json lookup: explicit path, else <cad file dir>/../data/cal.json, else ./data/cal.json
export function loadRoles({ cal, roles, near } = {}) {
  if (roles) return JSON.parse(fs.readFileSync(roles, 'utf8'));
  const cands = [cal, near && path.join(path.dirname(near), '..', 'data', 'cal.json'), 'data/cal.json'].filter(Boolean);
  for (const p of cands) if (fs.existsSync(p)) { const c = JSON.parse(fs.readFileSync(p, 'utf8')); return c.roles || {}; }
  return {};
}
