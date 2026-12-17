// Geometry for World mode: trees, buildings, animals, roadside things, bridges. Low-poly, vertex coloured.
import * as THREE from './vendor/three.module.min.js';
import { terrainAt, pointAt, mulberry32 } from './routes.js';

// ---------- geometry helpers ----------
export function part(geo, color, m) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (m) g.applyMatrix4(m);
  const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}
export function merge(list) {
  let n = 0; for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), colr = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) { pos.set(g.attributes.position.array, o); colr.set(g.attributes.color.array, o); o += g.attributes.position.count * 3; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colr, 3));
  out.computeVertexNormals();
  return out;
}
export const M = (x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

// scenery models, ~1 m tall, scaled per instance
export function sceneryGeo(type, B) {
  const trunk = '#5B4331';
  const cone = (r, h, y, c) => part(new THREE.ConeGeometry(r, h, 7, 1, true), c, M(0, y, 0));
  const cone8 = (r, h, y, c) => part(new THREE.ConeGeometry(r, h, 8, 1, true), c, M(0, y, 0, 1, 1, 1, 0, y * 7, 0));
  const crown = (c1, c2, c3) => [blob(0.36, 0, 0.64, 0, c1, 1, 0.9, 1), blob(0.26, 0.2, 0.8, 0.08, c2), blob(0.24, -0.17, 0.74, -0.12, c3), blob(0.2, 0.02, 0.92, -0.05, c2)];
  const blob = (r, x, y, z, c, sx = 1, sy = 1, sz = 1) => part(new THREE.IcosahedronGeometry(r, 0), c, M(x, y, z, sx, sy, sz));
  const stick = (r0, r1, h, x, y, z, c, rx = 0, rz = 0) => part(new THREE.CylinderGeometry(r1, r0, h, 5), c, M(x, y, z, 1, 1, 1, rx, 0, rz));
  switch (type) {
    case 'spruce': return merge([stick(0.06, 0.04, 0.25, 0, 0.12, 0, trunk), cone8(0.44, 0.36, 0.34, '#28502F'), cone8(0.38, 0.33, 0.5, '#2C5733'), cone8(0.31, 0.3, 0.64, '#305E37'),
      cone8(0.23, 0.27, 0.78, '#35663B'), cone8(0.14, 0.24, 0.9, '#3A6E40')]);
    case 'snowspruce': return merge([stick(0.06, 0.04, 0.25, 0, 0.12, 0, trunk), cone(0.42, 0.46, 0.42, '#2B4A35'), cone(0.36, 0.2, 0.55, '#EEF3F7'),
      cone(0.33, 0.4, 0.66, '#2E5038'), cone(0.27, 0.18, 0.77, '#F1F5F9'), cone(0.22, 0.34, 0.88, '#E9EFF4')]);
    case 'round': return merge([stick(0.07, 0.05, 0.45, 0, 0.22, 0, trunk), ...crown('#4E8A3A', '#5C9A42', '#47803A')]);
    case 'autumnA': return merge([stick(0.07, 0.05, 0.45, 0, 0.22, 0, trunk), ...crown('#D9772B', '#E58C34', '#C9682A')]);
    case 'autumnB': return merge([stick(0.07, 0.05, 0.45, 0, 0.22, 0, trunk), ...crown('#B9432B', '#C8542F', '#A93B27')]);
    case 'autumnC': return merge([stick(0.07, 0.05, 0.45, 0, 0.22, 0, trunk), ...crown('#D8B33A', '#E4C449', '#C9A333')]);
    case 'bush': return merge([blob(0.5, 0, 0.25, 0, '#4F7F38', 1, 0.6, 1), blob(0.3, 0.3, 0.35, 0.1, '#5E9040', 1, 0.7, 1)]);
    case 'juniper': return merge([stick(0.05, 0.04, 0.2, 0, 0.1, 0, trunk), blob(0.42, 0, 0.45, 0, '#4A6338', 0.9, 1.1, 0.9)]);
    case 'deadbush': return merge([stick(0.03, 0.01, 0.6, 0, 0.25, 0, '#8A6E52', 0.5, 0), stick(0.03, 0.01, 0.55, 0, 0.25, 0, '#8A6E52', -0.4, 0.4), stick(0.03, 0.01, 0.5, 0, 0.22, 0, '#7E6449', 0.1, -0.6)]);
    case 'rock': return merge([part(new THREE.DodecahedronGeometry(0.5, 0), B.rock || '#77756F', M(0, 0.15, 0, 1, 0.6, 0.85, 0.3, 0, 0.2))]);
    case 'cactus': return merge([stick(0.09, 0.08, 1.0, 0, 0.5, 0, '#4C7A3D'), stick(0.05, 0.05, 0.25, 0.14, 0.45, 0, '#4C7A3D', 0, Math.PI / 2),
      stick(0.05, 0.045, 0.3, 0.25, 0.6, 0, '#527F41'), stick(0.05, 0.05, 0.2, -0.12, 0.62, 0, '#4C7A3D', 0, Math.PI / 2), stick(0.045, 0.04, 0.25, -0.2, 0.75, 0, '#527F41')]);
    case 'umbrella': return merge([stick(0.06, 0.04, 0.75, 0.05, 0.37, 0, '#6A4E38', 0, -0.12), blob(0.45, 0.1, 0.82, 0, '#3E6B33', 1.1, 0.38, 1.1)]);
    case 'palm': {
      const p = [stick(0.06, 0.05, 0.3, 0, 0.15, 0, '#8B6B48'), stick(0.05, 0.045, 0.3, 0.03, 0.44, 0, '#94744F', 0, -0.15), stick(0.045, 0.04, 0.3, 0.09, 0.72, 0, '#8B6B48', 0, -0.25)];
      for (let k = 0; k < 7; k++) {
        const a = k / 7 * Math.PI * 2;
        p.push(part(new THREE.ConeGeometry(0.07, 0.62, 4), k % 2 ? '#3F8A36' : '#4C9A3E', M(0.14 + Math.cos(a) * 0.27, 0.86, Math.sin(a) * 0.27, 1, 1, 0.35, Math.sin(a) * 1.9, 0, -Math.cos(a) * 1.9)));
      }
      return merge(p);
    }
    case 'acacia': return merge([stick(0.06, 0.05, 0.55, 0, 0.27, 0, '#6B5038'), stick(0.04, 0.03, 0.35, 0.12, 0.6, 0, '#6B5038', 0, -0.6), stick(0.04, 0.03, 0.35, -0.12, 0.6, 0, '#6B5038', 0, 0.6),
      part(new THREE.CylinderGeometry(0.62, 0.5, 0.12, 9), '#6E8A3A', M(0, 0.78, 0)), blob(0.35, 0.2, 0.84, 0, '#7A9442', 1.2, 0.3, 1)]);
    case 'olive': return merge([stick(0.08, 0.06, 0.4, 0, 0.2, 0, '#6E5E4A', 0, 0.15), blob(0.36, 0.08, 0.52, 0, '#8A9A6A', 1.15, 0.7, 1), blob(0.25, -0.2, 0.48, 0.12, '#7E9060', 1, 0.7, 1)]);
    case 'cypress': return merge([stick(0.04, 0.03, 0.12, 0, 0.06, 0, trunk), blob(0.5, 0, 0.55, 0, '#2C4A2C', 0.28, 1.0, 0.28)]);
    case 'poplar': return merge([stick(0.05, 0.04, 0.15, 0, 0.07, 0, trunk), blob(0.5, 0, 0.55, 0, '#5A8C3C', 0.32, 1.0, 0.32)]);
    case 'deadtree': return merge([stick(0.07, 0.03, 0.9, 0, 0.45, 0, '#5A534E'), stick(0.03, 0.01, 0.4, 0.12, 0.62, 0, '#5A534E', 0, -0.7), stick(0.03, 0.01, 0.35, -0.1, 0.72, 0, '#5A534E', 0, 0.8)]);
    case 'hay': return merge([part(new THREE.CylinderGeometry(0.5, 0.5, 1.1, 10), '#D8B656', M(0, 0.5, 0, 1, 1, 1, 0, 0, Math.PI / 2))]);
    case 'house': {
      const roof = B.id === 'mediterranean' ? '#B75C3A' : '#6B4A3B';
      const shape = new THREE.Shape([new THREE.Vector2(-0.55, 0), new THREE.Vector2(0.55, 0), new THREE.Vector2(0, 0.42)]);
      const pr = new THREE.ExtrudeGeometry(shape, { depth: 1.5, bevelEnabled: false });
      return merge([part(new THREE.BoxGeometry(1, 0.7, 1.4), '#EDE6D6', M(0, 0.35, 0)), part(pr, roof, M(0, 0.7, -0.75)),
        part(new THREE.BoxGeometry(0.2, 0.3, 0.02), '#4A5560', M(0.2, 0.4, 0.71)), part(new THREE.BoxGeometry(0.2, 0.3, 0.02), '#4A5560', M(-0.25, 0.4, 0.71))]);
    }
  }
  return merge([blob(0.5, 0, 0.5, 0, '#888')]);
}
export const SCALE = {
  spruce: [9, 17], snowspruce: [8, 15], round: [7, 12], autumnA: [7, 12], autumnB: [7, 12], autumnC: [7, 12], bush: [1.2, 2.6], juniper: [2, 4],
  deadbush: [1, 1.8], rock: [1, 4.5], cactus: [3, 6.5], umbrella: [7, 11], palm: [7, 12], acacia: [6, 9], olive: [3.5, 5.5], cypress: [9, 15],
  poplar: [13, 20], deadtree: [5, 8], hay: [1.2, 1.5], house: [6, 9],
};
export const CLEAR = { house: 28, hay: 14, rock: 10 };
export const TREES = new Set(['spruce', 'snowspruce', 'round', 'autumnA', 'autumnB', 'autumnC', 'umbrella', 'palm', 'acacia', 'olive', 'cypress', 'poplar', 'juniper']);


// ---------- buildings ----------
const box = (w, h, d, c, x = 0, y = 0, z = 0, ry = 0) => part(new THREE.BoxGeometry(w, h, d), c, M(x, y, z, 1, 1, 1, 0, ry, 0));
const prism = (w, h, d, c, x, y, z, ry = 0) => {
  const sh = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
  const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false });
  return part(g, c, M(x, y, z - d / 2, 1, 1, 1, 0, ry, 0));
};
// house, unit width ~1 (scaled 6-9 m): walls are tinted per instance; windows are a separate part that lights up at night
export function houseGeo(B) {
  const roof = B.id === 'mediterranean' || B.id === 'tropical' ? '#B75C3A' : B.id === 'alpine' || B.id === 'winter' ? '#5A4636' : '#7A4A3A';
  const wall = B.id === 'alpine' || B.id === 'winter' ? '#E8DFCF' : '#F1EBDD';
  const body = [box(1, 1.3, 1.4, wall, 0, 0.05, 0), prism(1.18, 0.5, 1.56, roof, 0, 0.7, 0), box(0.16, 0.36, 0.16, '#8A7F74', 0.25, 0.95, -0.3),
    box(0.22, 0.4, 0.03, '#6B4A33', 0, 0.2, 0.71)];
  if (B.id === 'alpine' || B.id === 'winter' || B.id === 'spruce') body.push(box(1.04, 0.06, 0.3, '#6B4A33', 0, 0.5, 0.82));
  const win = [];
  for (const x of [-0.3, 0.3]) for (const z of [0.705, -0.705]) win.push(box(0.17, 0.2, 0.02, '#FFFFFF', x, 0.48, z));
  for (const z of [-0.35, 0.35]) for (const x of [0.505, -0.505]) win.push(box(0.02, 0.2, 0.17, '#FFFFFF', x, 0.48, z));
  return { body: merge(body), win: merge(win) };
}
export function churchGeo(B) {
  const wall = '#F2EDE2', roof = B.id === 'mediterranean' || B.id === 'tropical' ? '#B05A38' : '#58483E';
  const p = [box(9, 8, 16, wall, 0, 2.5, 0), prism(10.5, 5, 17, roof, 0, 6.5, 0), box(4.6, 19, 4.6, wall, 0, 8, 9.6),
    part(new THREE.ConeGeometry(3.4, 8, 4), roof, M(0, 21.5, 9.6, 1, 1, 1, 0, Math.PI / 4, 0)), box(2.2, 3.4, 0.2, '#5A3E2C', 0, 0.7, 11.95),
    box(0.15, 1.6, 0.15, '#C9A24A', 0, 26.3, 9.6), box(0.9, 0.15, 0.15, '#C9A24A', 0, 26.6, 9.6)];
  const win = [];
  for (const z of [-5, -1.5, 2, 5.5]) for (const x of [-4.52, 4.52]) win.push(box(0.06, 2.6, 1.1, '#FFFFFF', x, 4, z));
  win.push(part(new THREE.CircleGeometry(0.9, 16), '#FFFFFF', M(0, 15.5, 11.92)));
  return { body: merge(p), win: merge(win) };
}
export function lighthouseGeo() {
  const p = [];
  for (let k = 0; k < 6; k++) p.push(part(new THREE.CylinderGeometry(2.6 - (k + 1) * 0.18, 2.6 - k * 0.18, 3, 14), k % 2 ? '#C8322A' : '#F4F2EE', M(0, 1.5 + k * 3, 0)));
  p.push(part(new THREE.CylinderGeometry(4, 4, 3, 10), '#DCD6CB', M(0, -1.4, 0)));
  p.push(part(new THREE.CylinderGeometry(2.3, 2.3, 0.3, 14), '#2E3238', M(0, 18.2, 0)));
  p.push(part(new THREE.CylinderGeometry(1.4, 1.4, 2.0, 10, 1, true), '#E9F2F5', M(0, 19.4, 0)));
  p.push(part(new THREE.ConeGeometry(1.7, 1.6, 10), '#2E3238', M(0, 21.2, 0)));
  return merge(p);
}
export function pierGeo(len, w = 3.2) {
  const p = [box(w, 0.35, len, '#8A6A4C', 0, 0, len / 2)];
  for (let z = 2; z < len; z += 5) for (const x of [-w / 2, w / 2]) p.push(box(0.3, 4, 0.3, '#5E4A38', x, -1.8, z));
  return merge(p);
}

// ---------- props (real size, metres) ----------
export function propGeo(type, B) {
  switch (type) {
    case 'cow': return { body: merge([box(1.6, 0.75, 0.6, '#FFFFFF', 0, 1.0, 0), box(0.45, 0.4, 0.38, '#FFFFFF', 0.95, 1.18, 0), box(0.12, 0.2, 0.4, '#E9C7B8', 1.2, 1.08, 0),
      ...[[0.6, 0.2], [0.6, -0.2], [-0.6, 0.2], [-0.6, -0.2]].map(([x, z]) => box(0.14, 0.65, 0.14, '#3A3330', x, 0.33, z)), box(0.05, 0.5, 0.05, '#3A3330', -0.82, 0.95, 0)]) };
    case 'sheep': return { body: merge([part(new THREE.IcosahedronGeometry(0.45, 0), '#FFFFFF', M(0, 0.72, 0, 1.35, 0.9, 1)), box(0.22, 0.25, 0.22, '#2E2A28', 0.62, 0.85, 0),
      ...[[0.3, 0.15], [0.3, -0.15], [-0.3, 0.15], [-0.3, -0.15]].map(([x, z]) => box(0.08, 0.45, 0.08, '#2E2A28', x, 0.22, z))]) };
    case 'spectator': return {
      body: merge([box(0.5, 0.62, 0.3, '#FFFFFF', 0, 1.2, 0), box(0.13, 0.5, 0.13, '#FFFFFF', -0.33, 1.6, 0, 0), box(0.13, 0.5, 0.13, '#FFFFFF', 0.33, 1.6, 0)]),
      rest: merge([box(0.2, 0.9, 0.22, '#2A2E3A', -0.13, 0.45, 0), box(0.2, 0.9, 0.22, '#2A2E3A', 0.13, 0.45, 0), part(new THREE.IcosahedronGeometry(0.15, 1), '#D9A37E', M(0, 1.68, 0)),
        part(new THREE.IcosahedronGeometry(0.07, 0), '#D9A37E', M(-0.33, 1.9, 0)), part(new THREE.IcosahedronGeometry(0.07, 0), '#D9A37E', M(0.33, 1.9, 0))]) };
    case 'lamp': return { body: merge([box(0.14, 6, 0.14, '#4A4F57', 0, 3, 0), box(0.1, 0.1, 1.4, '#4A4F57', 0, 5.95, 0.65), box(0.4, 0.14, 0.6, '#3A3F46', 0, 5.9, 1.3)]),
      bulb: merge([box(0.32, 0.06, 0.5, '#FFFFFF', 0, 5.8, 1.3)]) };
    case 'bench': return { body: merge([box(1.7, 0.08, 0.45, '#8A5E3C', 0, 0.45, 0), box(1.7, 0.4, 0.06, '#8A5E3C', 0, 0.72, -0.2), box(0.08, 0.45, 0.4, '#3A3F46', -0.7, 0.22, 0), box(0.08, 0.45, 0.4, '#3A3F46', 0.7, 0.22, 0)]) };
    case 'mailbox': return { body: merge([box(0.08, 1.05, 0.08, '#5A4A3A', 0, 0.52, 0), box(0.32, 0.26, 0.45, '#FFFFFF', 0, 1.15, 0)]) };
    case 'kmpost': return { body: merge([box(0.22, 0.9, 0.14, '#F4F4F2', 0, 0.45, 0), box(0.23, 0.22, 0.15, '#D23B2F', 0, 0.95, 0)]) };
    case 'beachUmbrella': return { body: merge([box(0.05, 2.2, 0.05, '#DDD', 0, 1.1, 0), part(new THREE.ConeGeometry(1.3, 0.5, 8), '#FFFFFF', M(0, 2.25, 0))]) };
    case 'turbine': return { body: merge([part(new THREE.CylinderGeometry(1.1, 2.1, 72, 10), '#F3F4F6', M(0, 36, 0)), box(2.4, 2.6, 7, '#EEF0F2', 0, 72.5, 1.2),
      part(new THREE.SphereGeometry(1.3, 10, 8), '#E6E8EB', M(0, 72.5, 4.9))]) };
    case 'rotor': {
      const bl = []; for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2; bl.push(part(new THREE.BoxGeometry(1.6, 36, 0.25), '#F7F8FA', M(Math.sin(a) * 18.5, Math.cos(a) * 18.5, 0, 1, 1, 1, 0, 0, -a))); }
      return { body: merge(bl) };
    }
    case 'boat': return { body: merge([part(new THREE.CylinderGeometry(1.4, 0.9, 1.2, 4, 1), '#FFFFFF', M(0, 0.3, 0, 1, 1, 3.4, 0, Math.PI / 4, 0)), box(1.6, 0.8, 2.4, '#E9E6DF', 0, 1.1, -0.6),
      box(0.12, 9, 0.12, '#C9CDD2', 0, 5.2, 0.6), part(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1.3, 0.7), new THREE.Vector3(0, 9.3, 0.7), new THREE.Vector3(0, 1.3, 4.4)]), '#F8F6F0')]) };
    case 'rowboat': return { body: merge([part(new THREE.CylinderGeometry(0.75, 0.45, 0.5, 4, 1), '#8A5E3C', M(0, 0.1, 0, 1, 1, 2.6, 0, Math.PI / 4, 0))]) };
    case 'tuft': {
      const g = [];
      for (let k = 0; k < 3; k++) {
        const a = k / 3 * Math.PI, ca = Math.cos(a) * 0.32, sa = Math.sin(a) * 0.32;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute([-ca, 0, -sa, ca, 0, sa, ca * 0.3, 1, sa * 0.3, -ca, 0, -sa, ca * 0.3, 1, sa * 0.3, -ca * 0.4, 0.9, -sa * 0.4], 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute([0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 1.1, 1.1, 1.0, 0.55, 0.55, 0.55, 1.1, 1.1, 1.0, 1.05, 1.05, 1.0], 3));
        g.push(geo);
      }
      return { body: merge(g) };
    }
    case 'flower': return { body: merge([part(new THREE.IcosahedronGeometry(0.16, 0), '#FFFFFF', M(0, 0.42, 0, 1, 0.6, 1)), box(0.03, 0.4, 0.03, '#4E8A3A', 0, 0.2, 0)]) };
    case 'farCone': return { body: merge([part(new THREE.ConeGeometry(0.42, 0.95, 5, 1, true), '#FFFFFF', M(0, 0.5, 0))]) };
    case 'farBlob': return { body: merge([part(new THREE.OctahedronGeometry(0.42, 0), '#FFFFFF', M(0, 0.6, 0, 1, 0.9, 1))]) };
    case 'wing': {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.18, 0, 0, 0.2, 0.75, 0.02, -0.05], 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
      geo.computeVertexNormals();
      return { body: geo };
    }
  }
  return { body: merge([box(1, 1, 1, '#888')]) };
}

// ---------- clouds: one merged mesh per cloud ----------
export function cloudGeo(r, color, under) {
  const parts = [], n = 4 + Math.floor(r() * 5);
  for (let j = 0; j < n; j++) {
    const g = new THREE.IcosahedronGeometry(80 + r() * 90, 1);
    const p = g.attributes.position, c = new Float32Array(p.count * 3), top = new THREE.Color(color), bot = new THREE.Color(under);
    const ox = (r() - 0.5) * 340, oy = (r() - 0.5) * 40, oz = (r() - 0.5) * 150;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) * 0.55; p.setXYZ(i, p.getX(i) + ox, y + oy, p.getZ(i) + oz);
      const t = THREE.MathUtils.clamp(0.5 + y / 120, 0, 1), cc = bot.clone().lerp(top, t);
      c.set([cc.r, cc.g, cc.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); g.deleteAttribute('normal');
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  return merge(parts);
}

// ---------- bridges: deck, railings, piers/arches ----------
export function bridgeGeo(R, br) {
  const p = [], w = R.gravel ? 2.2 : 3.7, gorge = br.kind === 'gorge';
  const deck = gorge ? '#A7A39B' : '#9C948A', rail = gorge ? '#C9CDD2' : '#8A8178';
  const pos = [], colr = [];
  const P = (i, u, dy) => [R.X[i] - Math.sin(R.H[i]) * u, R.E[i] + dy, R.Z[i] + Math.cos(R.H[i]) * u];
  const quad = (a, b, c, d, cc) => { pos.push(...a, ...c, ...b, ...b, ...c, ...d); const co = new THREE.Color(cc); for (let k = 0; k < 6; k++) colr.push(co.r, co.g, co.b); };
  const W = w + 1.1;
  for (let i = br.i0; i < br.i1; i++) {
    const j = i + 1;
    quad(P(i, -W, -0.05), P(i, W, -0.05), P(j, -W, -0.05), P(j, W, -0.05), deck);           // top shoulders under road
    quad(P(i, -W, -1.3), P(i, W, -1.3), P(j, -W, -1.3), P(j, W, -1.3), deck);
    for (const sd of [-1, 1]) {
      quad(P(i, sd * W, -1.3), P(i, sd * W, 0.25), P(j, sd * W, -1.3), P(j, sd * W, 0.25), deck);
      quad(P(i, sd * W, 1.05), P(i, sd * W, 1.15), P(j, sd * W, 1.05), P(j, sd * W, 1.15), rail);
      quad(P(i, sd * (W - 0.05), 0.25), P(i, sd * (W - 0.05), 0.45), P(j, sd * (W - 0.05), 0.25), P(j, sd * (W - 0.05), 0.45), deck);
    }
    if (i % 2 === 0) for (const sd of [-1, 1]) { const a = P(i, sd * W, 0.25), b = P(i, sd * W, 1.1); p.push(part(new THREE.BoxGeometry(0.09, 0.85, 0.09), rail, M((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2))); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  p.push(g);
  // piers down to the ground
  const span = (br.i1 - br.i0) * R.ds, n = gorge ? Math.max(1, Math.round(span / 32)) : Math.max(1, Math.round(span / 26));
  for (let k = 1; k <= n; k++) {
    const i = Math.round(br.i0 + (br.i1 - br.i0) * k / (n + 1)), x = R.X[i], z = R.Z[i];
    const g0 = terrainAt(R, x, z), top = R.E[i] - 1.3, hgt = top - g0 + 2;
    if (hgt < 1) continue;
    const t = gorge ? 2.6 : 1.6;
    p.push(part(new THREE.BoxGeometry(t, hgt, W * 1.5), gorge ? '#B3AEA5' : '#8F877C', M(x, g0 - 2 + hgt / 2, z, 1, 1, 1, 0, -R.H[i], 0)));
    if (gorge) p.push(part(new THREE.BoxGeometry(t + 1.2, 1.2, W * 2 + 0.6), '#A29D94', M(x, top - 0.4, z, 1, 1, 1, 0, -R.H[i], 0)));
  }
  return merge(p.map(x => x.index ? x.toNonIndexed() : x));
}
