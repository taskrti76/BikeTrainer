// 3D World mode: low-poly world streamed around the rider, avatar + ghost riders, simple ride physics.
import * as THREE from './vendor/three.module.min.js';
import { terrainAt, groundColor, pointAt, mulberry32 } from './routes.js';

const QUALITY = {
  high: { pr: 1.75, nearR: 620, farR: 3200, nearSeg: 16, scen: 1.0, cap: 4200, ahead: 1700, aa: true },
  medium: { pr: 1.3, nearR: 520, farR: 2400, nearSeg: 14, scen: 0.65, cap: 2600, ahead: 1300, aa: true },
  low: { pr: 1.0, nearR: 380, farR: 1700, nearSeg: 12, scen: 0.4, cap: 1500, ahead: 900, aa: false },
};
const NEAR = 128, FAR = 512;
const col = h => new THREE.Color(h);
// vertex colours are given in sRGB; three.js expects linear
const lin = c => [Math.pow(c[0], 2.2), Math.pow(c[1], 2.2), Math.pow(c[2], 2.2)];

// ---------- geometry helpers ----------
function part(geo, color, m) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (m) g.applyMatrix4(m);
  const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}
function merge(list) {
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
const M = (x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

// scenery models, ~1 m tall, scaled per instance
function sceneryGeo(type, B) {
  const trunk = '#5B4331';
  const cone = (r, h, y, c) => part(new THREE.ConeGeometry(r, h, 7, 1, true), c, M(0, y, 0));
  const blob = (r, x, y, z, c, sx = 1, sy = 1, sz = 1) => part(new THREE.IcosahedronGeometry(r, 0), c, M(x, y, z, sx, sy, sz));
  const stick = (r0, r1, h, x, y, z, c, rx = 0, rz = 0) => part(new THREE.CylinderGeometry(r1, r0, h, 5), c, M(x, y, z, 1, 1, 1, rx, 0, rz));
  switch (type) {
    case 'spruce': return merge([stick(0.06, 0.04, 0.25, 0, 0.12, 0, trunk), cone(0.42, 0.46, 0.42, '#2B5532'), cone(0.33, 0.4, 0.64, '#2F5E36'), cone(0.22, 0.34, 0.85, '#33663A')]);
    case 'snowspruce': return merge([stick(0.06, 0.04, 0.25, 0, 0.12, 0, trunk), cone(0.42, 0.46, 0.42, '#2B4A35'), cone(0.36, 0.2, 0.55, '#EEF3F7'),
      cone(0.33, 0.4, 0.66, '#2E5038'), cone(0.27, 0.18, 0.77, '#F1F5F9'), cone(0.22, 0.34, 0.88, '#E9EFF4')]);
    case 'round': return merge([stick(0.07, 0.05, 0.45, 0, 0.22, 0, trunk), blob(0.38, 0, 0.66, 0, '#4E8A3A', 1, 0.9, 1), blob(0.25, 0.18, 0.8, 0.1, '#5C9A42')]);
    case 'autumnA': return merge([stick(0.07, 0.05, 0.45, 0, 0.22, 0, trunk), blob(0.38, 0, 0.66, 0, '#D9772B', 1, 0.9, 1), blob(0.25, 0.18, 0.8, 0.1, '#E58C34')]);
    case 'autumnB': return merge([stick(0.07, 0.05, 0.45, 0, 0.22, 0, trunk), blob(0.38, 0, 0.66, 0, '#B9432B', 1, 0.9, 1), blob(0.24, -0.15, 0.82, 0.1, '#C8542F')]);
    case 'autumnC': return merge([stick(0.07, 0.05, 0.45, 0, 0.22, 0, trunk), blob(0.38, 0, 0.66, 0, '#D8B33A', 1, 0.9, 1), blob(0.24, 0.12, 0.84, -0.1, '#E4C449')]);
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
const SCALE = {
  spruce: [9, 17], snowspruce: [8, 15], round: [7, 12], autumnA: [7, 12], autumnB: [7, 12], autumnC: [7, 12], bush: [1.2, 2.6], juniper: [2, 4],
  deadbush: [1, 1.8], rock: [1, 4.5], cactus: [3, 6.5], umbrella: [7, 11], palm: [7, 12], acacia: [6, 9], olive: [3.5, 5.5], cypress: [9, 15],
  poplar: [13, 20], deadtree: [5, 8], hay: [1.2, 1.5], house: [6, 9],
};
const CLEAR = { house: 28, hay: 14, rock: 10 };
const TREES = new Set(['spruce', 'snowspruce', 'round', 'autumnA', 'autumnB', 'autumnC', 'umbrella', 'palm', 'acacia', 'olive', 'cypress', 'poplar', 'juniper']);

class Pool {
  constructor(geo, mat, cap) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.free = []; this.used = new Uint8Array(cap);
    const z = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = cap - 1; i >= 0; i--) { this.mesh.setMatrixAt(i, z); this.free.push(i); }
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.dirty = true;
  }
  add(m, c) { const s = this.free.pop(); if (s === undefined) return -1; this.used[s] = 1; this.mesh.setMatrixAt(s, m); this.mesh.setColorAt(s, c); this.dirty = true; return s; }
  remove(s) { this.used[s] = 0; this.mesh.setMatrixAt(s, new THREE.Matrix4().makeScale(0, 0, 0)); this.free.push(s); this.free.sort((a, b) => b - a); this.dirty = true; }
  flush() { if (!this.dirty) return; let hi = this.used.length - 1; while (hi >= 0 && !this.used[hi]) hi--; this.mesh.count = hi + 1; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true; this.dirty = false; }
}

// ---------- rider model ----------
function makeRider(jersey, ghost) {
  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body);
  const mk = (c, extra = {}) => new THREE.MeshLambertMaterial(Object.assign({ color: c }, ghost ? { transparent: true, opacity: 0.62, depthWrite: false } : {}, extra));
  const mJ = mk(jersey), mJ2 = mk(new THREE.Color(jersey).multiplyScalar(0.8)), mD = mk('#1C1D22'), mS = mk('#D9A37E'), mW = mk('#F2F3F5'), mB = mk(ghost ? jersey : '#2A2D35'), mT = mk('#111');
  const cyl = (r, m) => { const x = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 8), m); body.add(x); return x; };
  const seg = (mesh, a, b) => {
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    mesh.scale.set(1, len, 1);
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // bike
  const wheelGeo = new THREE.TorusGeometry(0.335, 0.022, 6, 28);
  const wF = new THREE.Mesh(wheelGeo, mT), wR = new THREE.Mesh(wheelGeo, mT);
  wF.rotation.y = wR.rotation.y = Math.PI / 2; wF.position.set(0, 0.34, 0.56); wR.position.set(0, 0.34, -0.44);
  body.add(wF, wR);
  const hubGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.01, 14);
  for (const w of [wF, wR]) { const hub = new THREE.Mesh(hubGeo, mk('#3A3D44', { transparent: true, opacity: 0.25, depthWrite: false })); hub.rotation.z = Math.PI / 2; hub.position.copy(w.position); body.add(hub); }
  const BB = V(0, 0.29, 0), RA = V(0, 0.34, -0.44), FA = V(0, 0.34, 0.56), ST = V(0, 0.8, -0.16), HT = V(0, 0.76, 0.47), HB = V(0, 0.84, 0.54);
  for (const [a, b] of [[BB, RA], [BB, ST], [ST, RA], [BB, HT], [ST, HT], [HT, FA]]) seg(cyl(0.02, mB), a, b);
  seg(cyl(0.015, mD), HT, HB);
  const bars = cyl(0.014, mD); seg(bars, V(-0.21, 0.86, 0.56), V(0.21, 0.86, 0.56));
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.26), mD); saddle.position.set(0, 0.85, -0.18); body.add(saddle);
  const crankL = cyl(0.014, mD), crankR = cyl(0.014, mD);
  // rider
  const thighL = cyl(0.062, mD), thighR = cyl(0.062, mD), shinL = cyl(0.045, mS), shinR = cyl(0.045, mS);
  const footL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.2), mW), footR = footL.clone(); body.add(footL, footR);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.32, 4, 10), mJ); body.add(torso);
  const stripe = new THREE.Mesh(new THREE.CapsuleGeometry(0.152, 0.06, 4, 10), mW); body.add(stripe);
  const upL = cyl(0.05, mJ2), upR = cyl(0.05, mJ2), loL = cyl(0.04, mS), loR = cyl(0.04, mS);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), mS); body.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 8, 0, Math.PI * 2, 0, Math.PI / 1.8), ghost ? mJ : mW); body.add(helmet);
  const L1 = 0.45, L2 = 0.45, A1 = 0.3, A2 = 0.3;
  const leg = (x, ang, thigh, shin, foot, crank) => {
    const hip = V(x, 0.93, -0.13);
    const pedal = V(x * 1.1, BB.y + Math.sin(ang) * 0.17, BB.z + Math.cos(ang) * 0.17);
    const dz = pedal.z - hip.z, dy = pedal.y - hip.y;
    let dl = Math.hypot(dz, dy); const ul = Math.min(dl, L1 + L2 - 0.001);
    const a1 = Math.acos(Math.min(1, (L1 * L1 + ul * ul - L2 * L2) / (2 * L1 * ul)));
    const ux = dz / dl, uy = dy / dl, px = -uy, py = ux;          // perpendicular pointing forward
    const sgn = px > 0 ? 1 : -1;
    const knee = V(x, hip.y + L1 * (Math.cos(a1) * uy + Math.sin(a1) * py * sgn), hip.z + L1 * (Math.cos(a1) * ux + Math.sin(a1) * px * sgn));
    seg(thigh, hip, knee); seg(shin, knee, pedal);
    foot.position.copy(pedal).add(V(0, 0.02, 0.03));
    seg(crank, V(x * 0.5, BB.y, BB.z), V(x * 1.1, pedal.y, pedal.z));
  };
  const arm = (x, up, lo) => {
    const sh = V(x * 0.19, 1.27, 0.27), hand = V(x * 0.21, 0.88, 0.55);
    const d = hand.clone().sub(sh), dl = d.length(), a1 = Math.acos(Math.min(1, (A1 * A1 + dl * dl - A2 * A2) / (2 * A1 * dl)));
    const u = d.clone().normalize(), perp = V(x * 0.4, -1, 0).cross(u).cross(u).normalize().multiplyScalar(-1);
    const elbow = sh.clone().add(u.clone().multiplyScalar(Math.cos(a1) * A1)).add(perp.multiplyScalar(Math.sin(a1) * A1));
    seg(up, sh, elbow); seg(lo, elbow, hand);
  };
  let theta = 0;
  const update = (crank, roll, bob) => {
    theta = crank;
    leg(-0.1, crank, thighL, shinL, footL, crankL);
    leg(0.1, crank + Math.PI, thighR, shinR, footR, crankR);
    const hipC = V(0, 0.96 + bob, -0.1), shC = V(0, 1.27 + bob, 0.28);
    seg(torso, hipC, shC); torso.scale.set(1, 1, 1);
    torso.position.copy(hipC).add(shC).multiplyScalar(0.5);
    stripe.position.copy(torso.position); stripe.quaternion.copy(torso.quaternion);
    arm(-1, upL, loL); arm(1, upR, loR);
    head.position.set(0, 1.42 + bob, 0.43); helmet.position.set(0, 1.45 + bob, 0.42); helmet.rotation.x = -0.35;
    body.rotation.z = roll;
  };
  update(0, 0, 0);
  return { group: g, update, wheels: [wF, wR] };
}

function label(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(10,12,16,.75)'; x.beginPath(); x.roundRect(4, 8, 248, 48, 24); x.fill();
  x.fillStyle = color; x.beginPath(); x.arc(32, 32, 10, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.font = '600 26px Inter, system-ui, sans-serif'; x.textBaseline = 'middle'; x.fillText(text, 52, 33);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false, transparent: true }));
  s.scale.set(1.5, 0.375, 1); s.position.set(0, 2.1, 0); s.userData.isLabel = true;
  return s;
}

// ---------- the world ----------
export class World {
  constructor(canvas, route, cfg) {
    this.R = route; this.B = route.biome; this.cfg = cfg;
    this.q = QUALITY[cfg.quality] || QUALITY.high;
    const q = this.q, B = this.B;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: q.aa, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pr));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 9000);
    const far = Math.min(B.far, q.farR * 0.95);
    this.scene.fog = new THREE.Fog(col(B.fog), 140, far);
    this.scene.background = col(B.fog);
    this.scene.add(new THREE.HemisphereLight(col(B.sky[0]).lerp(col('#ffffff'), 0.4), col(B.grass).multiplyScalar(0.6), 1.15));
    const sun = new THREE.DirectionalLight(col(B.sunColor || '#FFF4E0'), 1.55);
    this.sunDir = new THREE.Vector3(...B.sun).normalize();
    sun.position.copy(this.sunDir).multiplyScalar(100); this.scene.add(sun);
    this.terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.roadMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.makeSky();
    if (route.water) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), new THREE.MeshLambertMaterial({ color: route.water.color, transparent: true, opacity: 0.9 }));
      w.rotation.x = -Math.PI / 2; w.position.y = route.water.level; this.water = w; this.scene.add(w);
    }
    // scenery pools
    this.pools = {};
    const types = new Set(B.scenery.map(s => s[0]));
    const smat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    for (const t of types) {
      const p = new Pool(sceneryGeo(t, B), smat, Math.round(q.cap * (t === 'house' ? 0.1 : t === 'hay' ? 0.2 : 1)));
      this.pools[t] = p; this.scene.add(p.mesh);
    }
    this.tiles = new Map(); this.roads = new Map();
    this.buildTunnels(); this.buildGates();
    // riders
    const me = makeRider(cfg.jersey || '#FF8A3D', false);
    this.scene.add(me.group);
    this.me = { model: me, s: 6, v: 0, lane: 1.7, laneT: 1.7, crank: 0, P: 0, cad: 0, draft: 0, name: 'You', color: cfg.jersey || '#FF8A3D' };
    this.ghosts = (cfg.ghosts || []).map((gh, k) => {
      const m = makeRider(gh.color, true);
      const lb = label(`${gh.name} · ${gh.pct}%`, gh.color); m.group.add(lb); m.label = lb;
      this.scene.add(m.group);
      const lane = [0.6, 2.6, 1.0, 2.2, 1.6][k % 5];
      return { model: m, s: 8 + k * 2.2 + (k % 2) * 1.2, v: 0, lane, laneT: lane, baseLane: lane, crank: k, P: 0, cad: 0, draft: 0, pct: gh.pct, name: gh.name, color: gh.color, ph: k * 1.7 };
    });
    this.riders = [this.me, ...this.ghosts];
    this.t = 0; this.finished = false; this.view = 0;
    this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3(); this.camInit = false;
    this.tmp = {}; this.tmp2 = {};
    this.resize();
    this.updateTiles(true);
    this.updateRoads();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement);
  }

  makeSky() {
    const B = this.B;
    const geo = new THREE.SphereGeometry(8000, 32, 16), n = geo.attributes.position.count, c = new Float32Array(n * 3);
    const top = col(B.sky[0]), hor = col(B.sky[1]), fog = col(B.fog);
    for (let i = 0; i < n; i++) {
      const y = geo.attributes.position.getY(i) / 8000;
      const cc = y > 0 ? hor.clone().lerp(top, Math.pow(Math.min(1, y * 2.2), 0.8)) : fog.clone();
      c.set([cc.r, cc.g, cc.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    this.sky.renderOrder = -2; this.scene.add(this.sky);
    const sunCol = col(B.sunColor || '#FFF6DA');
    this.sunDisc = new THREE.Mesh(new THREE.CircleGeometry(190, 32), new THREE.MeshBasicMaterial({ color: sunCol, fog: false, depthWrite: false }));
    this.sunGlow = new THREE.Mesh(new THREE.CircleGeometry(700, 32), new THREE.MeshBasicMaterial({ color: sunCol, fog: false, transparent: true, opacity: 0.18, depthWrite: false }));
    this.sunDisc.renderOrder = this.sunGlow.renderOrder = -1;
    this.scene.add(this.sunGlow, this.sunDisc);
    // clouds
    this.clouds = new THREE.Group();
    const r = mulberry32(this.R.def.seed + 99), cm = new THREE.MeshBasicMaterial({ color: B.id === 'volcanic' ? '#E9B79A' : B.id === 'winter' ? '#E3E8EE' : '#FFFFFF', fog: false, transparent: true, opacity: 0.85, depthWrite: false });
    const nClouds = B.id === 'desert' || B.id === 'savanna' ? 6 : B.id === 'winter' ? 22 : 14;
    for (let k = 0; k < nClouds; k++) {
      const cl = new THREE.Group(), a = r() * Math.PI * 2, d = 2600 + r() * 2800;
      for (let j = 0; j < 4 + r() * 4; j++) {
        const b = new THREE.Mesh(new THREE.IcosahedronGeometry(80 + r() * 90, 1), cm);
        b.position.set((r() - 0.5) * 320, (r() - 0.5) * 40, (r() - 0.5) * 140); b.scale.y = 0.55; cl.add(b);
      }
      cl.position.set(Math.cos(a) * d, 700 + r() * 600, Math.sin(a) * d);
      this.clouds.add(cl);
    }
    this.clouds.renderOrder = -1;
    this.scene.add(this.clouds);
  }

  // ---------- terrain tiles ----------
  tileNeeded(px, pz) {
    const q = this.q, need = new Map();
    const f0x = Math.floor((px - q.farR) / FAR), f1x = Math.floor((px + q.farR) / FAR);
    const f0z = Math.floor((pz - q.farR) / FAR), f1z = Math.floor((pz + q.farR) / FAR);
    for (let ix = f0x; ix <= f1x; ix++) for (let iz = f0z; iz <= f1z; iz++) {
      const cx = (ix + 0.5) * FAR, cz = (iz + 0.5) * FAR, d = Math.hypot(cx - px, cz - pz);
      if (d > q.farR + 362) continue;
      if (d < q.nearR + 180) {
        for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
          const nx = ix * 4 + a, nz = iz * 4 + b;
          need.set(`n${nx},${nz}`, { lvl: 'n', ix: nx, iz: nz, d: Math.hypot((nx + 0.5) * NEAR - px, (nz + 0.5) * NEAR - pz), parent: `f${ix},${iz}` });
        }
      } else need.set(`f${ix},${iz}`, { lvl: 'f', ix, iz, d });
    }
    return need;
  }

  updateTiles(all) {
    const p = this.focus || { x: this.R.X[0], z: this.R.Z[0] };
    const need = this.tileNeeded(p.x, p.z);
    this.dropUnneeded(need);
    const todo = [...need.entries()].filter(([k]) => !this.tiles.has(k)).sort((a, b) => a[1].d - b[1].d);
    const t0 = performance.now();
    for (const [k, t] of todo) {
      if (!all && performance.now() - t0 > 7) break;
      this.tiles.set(k, this.buildTile(t));
    }
    this.dropUnneeded(need);
    for (const p of Object.values(this.pools)) p.flush();
  }

  // remove tiles that are no longer needed once their replacement exists
  dropUnneeded(need) {
    for (const [k, tile] of this.tiles) {
      if (need.has(k)) continue;
      let covered = true;
      if (tile.lvl === 'n') { const pk = `f${Math.floor(tile.ix / 4)},${Math.floor(tile.iz / 4)}`; covered = !need.has(pk) || this.tiles.has(pk); }
      else for (let a = 0; a < 4 && covered; a++) for (let b = 0; b < 4; b++) { const ck = `n${tile.ix * 4 + a},${tile.iz * 4 + b}`; if (need.has(ck) && !this.tiles.has(ck)) { covered = false; break; } }
      if (covered) this.dropTile(k, tile);
    }
  }

  buildTile(t) {
    const size = t.lvl === 'n' ? NEAR : FAR, seg = t.lvl === 'n' ? this.q.nearSeg : 16, step = size / seg;
    const x0 = t.ix * size, z0 = t.iz * size, R = this.R, n1 = seg + 1;
    const hs = new Float32Array(n1 * n1), infos = new Array(n1 * n1);
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      const info = {}; hs[j * n1 + i] = terrainAt(R, x0 + i * step, z0 + j * step, info); infos[j * n1 + i] = info;
    }
    const nv = n1 * n1 + seg * 4;
    const pos = new Float32Array(nv * 3), colr = new Float32Array(nv * 3), idx = [];
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      const k = j * n1 + i, h = hs[k];
      const hx = hs[j * n1 + Math.min(seg, i + 1)] - hs[j * n1 + Math.max(0, i - 1)];
      const hz = hs[Math.min(seg, j + 1) * n1 + i] - hs[Math.max(0, j - 1) * n1 + i];
      const slope = Math.hypot(hx, hz) / (2 * step);
      const x = x0 + i * step, z = z0 + j * step;
      pos.set([x, h, z], k * 3);
      colr.set(lin(groundColor(R, x, z, h, slope, infos[k])), k * 3);
      if (i < seg && j < seg) { const a = k, b = k + 1, c = k + n1, d = k + n1 + 1; idx.push(a, c, b, b, c, d); }
    }
    // skirt around the edge hides cracks between tiles of different detail
    const ring = [];
    for (let i = 0; i < seg; i++) ring.push(i);
    for (let j = 0; j < seg; j++) ring.push(j * n1 + seg);
    for (let i = seg; i > 0; i--) ring.push(seg * n1 + i);
    for (let j = seg; j > 0; j--) ring.push(j * n1);
    ring.forEach((k, r) => {
      const v = n1 * n1 + r;
      pos.set([pos[k * 3], pos[k * 3 + 1] - 18, pos[k * 3 + 2]], v * 3);
      colr.set([colr[k * 3] * 0.8, colr[k * 3 + 1] * 0.8, colr[k * 3 + 2] * 0.8], v * 3);
    });
    for (let r = 0; r < ring.length; r++) {
      const a = ring[r], b = ring[(r + 1) % ring.length], a2 = n1 * n1 + r, b2 = n1 * n1 + (r + 1) % ring.length;
      idx.push(a, a2, b, b, a2, b2, a, b, a2, b, b2, a2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colr, 3));
    geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.terrainMat);
    this.scene.add(mesh);
    const tile = { lvl: t.lvl, ix: t.ix, iz: t.iz, mesh, slots: [] };
    if (t.lvl === 'n') this.scatter(tile, x0, z0);
    return tile;
  }

  scatter(tile, x0, z0) {
    const R = this.R, B = this.B, rnd = mulberry32((tile.ix * 73856093) ^ (tile.iz * 19349663) ^ R.def.seed);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(), info = {};
    const area = NEAR * NEAR;
    for (const [type, dens] of B.scenery) {
      const pool = this.pools[type]; if (!pool) continue;
      const cnt = Math.round(dens * area * this.q.scen * (TREES.has(type) ? 2 : 1));
      for (let k = 0; k < cnt; k++) {
        const x = x0 + rnd() * NEAR, z = z0 + rnd() * NEAR, rr = rnd(), rs = rnd(), rc = rnd();
        const h = terrainAt(R, x, z, info);
        if (info.ad < (CLEAR[type] || 9) + (TREES.has(type) ? 2 : 0)) continue;
        if (info.tunnel && info.ad < 40) continue;
        if (R.water && h < R.water.level + (type === 'palm' ? 0.8 : 2)) continue;
        if (TREES.has(type)) {
          const accept = Math.min(1, Math.max(0.04, 0.3 + info.forest * 2.4));
          if (rr > accept) continue;
          if (B.treeline && h > B.treeline + rs * 200) continue;
          if (h > R.snowLine - 40 && !B.snowAll) continue;
        }
        if (type === 'house' && info.ad > 160) continue;
        const [s0, s1] = SCALE[type] || [1, 2], s = s0 + (s1 - s0) * rs;
        e.set(type === 'rock' ? rr * 0.6 : 0, rr * Math.PI * 2, 0);
        if (type === 'house') { const pt = pointAt(R, info.i * R.ds, this.tmp2); e.set(0, Math.PI / 2 - pt.h + (rr > 0.5 ? 0 : Math.PI), 0); }
        q.setFromEuler(e);
        m.compose(new THREE.Vector3(x, h - 0.15, z), q, new THREE.Vector3(s, s * (type === 'rock' ? 0.8 + rc * 0.6 : 1), s));
        const v = 0.82 + rc * 0.3; c.setRGB(v, v, v);
        const slot = pool.add(m, c);
        if (slot >= 0) tile.slots.push([pool, slot]);
      }
    }
  }

  dropTile(k, tile) {
    this.scene.remove(tile.mesh); tile.mesh.geometry.dispose();
    for (const [pool, slot] of tile.slots) pool.remove(slot);
    this.tiles.delete(k);
  }

  // ---------- road ----------
  updateRoads() {
    const R = this.R, CH = 200, i = Math.floor(this.me.s / R.ds);
    const a = Math.max(0, Math.floor((i - 200) / CH)), b = Math.min(Math.floor((R.N - 2) / CH), Math.floor((i + this.q.ahead / R.ds) / CH));
    for (let c = a; c <= b; c++) if (!this.roads.has(c)) { const m = this.buildRoad(c * CH, Math.min(R.N - 1, (c + 1) * CH)); this.roads.set(c, m); this.scene.add(m); }
    for (const [c, m] of this.roads) if (c < a || c > b) { this.scene.remove(m); m.geometry.dispose(); this.roads.delete(c); }
  }

  buildRoad(i0, i1) {
    const R = this.R, B = this.B, gr = R.gravel, w = gr ? 2.2 : 3.7;
    const pos = [], colr = [];
    const tone = B.roadTone || 1;
    const asph = [0.2 * tone, 0.21 * tone, 0.23 * tone], white = [0.92, 0.92, 0.9];
    const rnd = mulberry32(i0 + 7);
    const quad = (a, b, c, d, ca, cb = ca) => {
      pos.push(...a, ...c, ...b, ...b, ...c, ...d);
      const la = lin(ca), lb = lin(cb);
      colr.push(...la, ...lb, ...la, ...la, ...lb, ...lb);
    };
    const P = (i, u, dy = 0) => { const h = R.H[i]; const crown = gr ? 0 : 0.06 * (1 - (u / w) ** 2); return [R.X[i] - Math.sin(h) * u, R.E[i] + 0.14 + crown + dy, R.Z[i] + Math.cos(h) * u]; };
    const strips = gr ? [[-w, -w * 0.4], [-w * 0.4, w * 0.4], [w * 0.4, w]] : [[-w, -w + 0.16], [-w + 0.16, -0.07], [-0.07, 0.07], [0.07, w - 0.16], [w - 0.16, w]];
    const railSide = R.water ? R.water.side : -1;
    for (let i = i0; i < i1; i++) {
      const s = i * R.ds, tun = R.T[i];
      for (let k = 0; k < strips.length; k++) {
        const [u0, u1] = strips[k];
        let c;
        if (gr) { const v = 0.9 + rnd() * 0.2; c = k === 1 ? [0.52 * v, 0.43 * v, 0.31 * v] : [0.6 * v, 0.5 * v, 0.36 * v]; }
        else if (k === 0 || k === 4) c = white;
        else if (k === 2) c = Math.floor(s / 6) % 2 === 0 ? white : asph;
        else { const v = 0.95 + rnd() * 0.1; c = [asph[0] * v, asph[1] * v, asph[2] * v]; }
        if (tun) c = c.map(x => x * 0.75);
        quad(P(i, u0), P(i, u1), P(i + 1, u0), P(i + 1, u1), c);
      }
      if (B.rail && !tun) {
        const u = railSide * (w + 0.7);
        quad(P(i, u, 0.5), P(i, u, 0.78), P(i + 1, u, 0.5), P(i + 1, u, 0.78), [0.78, 0.8, 0.82]);
        if (i % 2 === 0) { const a = P(i, u, 0), b = P(i, u, 0.62), a2 = P(i, u + 0.1 * railSide, 0), b2 = P(i, u + 0.1 * railSide, 0.62); a2[0] += 0.08; b2[0] += 0.08; quad(a, b, a2, b2, [0.45, 0.46, 0.48]); }
      }
      if (B.poles && !tun && i % 20 === 0) {
        for (const sd of [-1, 1]) {
          const u = sd * (w + 1.4), base = P(i, u, -0.1), h = R.H[i];
          for (let k = 0; k < 4; k++) {
            const y0 = k * 0.45, y1 = y0 + 0.45, cc = k % 2 ? [0.1, 0.1, 0.1] : [0.95, 0.45, 0.1];
            const dx = Math.cos(h) * 0.05, dz = Math.sin(h) * 0.05;
            quad([base[0] - dx, base[1] + y0, base[2] - dz], [base[0] - dx, base[1] + y1, base[2] - dz], [base[0] + dx, base[1] + y0, base[2] + dz], [base[0] + dx, base[1] + y1, base[2] + dz], cc);
          }
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    return new THREE.Mesh(geo, this.roadMat);
  }

  // ---------- tunnels, gates ----------
  buildTunnels() {
    const R = this.R, B = this.B;
    const prof = [[-3.8, 0.12], [-5.4, 0.12], [-5.4, 3.6]];
    for (let k = 0; k <= 14; k++) { const a = Math.PI - k / 14 * Math.PI; prof.push([Math.cos(a) * 5.4, 3.6 + Math.sin(a) * 5.4]); }
    prof.push([5.4, 0.12], [3.8, 0.12]);
    const tmat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false });
    const rockMat = new THREE.MeshLambertMaterial({ color: '#9A9EA3', flatShading: true });
    for (const [i0, i1] of R.tunnels) {
      const pos = [], colr = [];
      for (let i = i0; i < i1; i += 2) {
        const j = Math.min(i + 2, i1);
        for (let k = 0; k < prof.length - 1; k++) {
          const p = (ii, kk) => { const h = R.H[ii], [u, v] = prof[kk]; return [R.X[ii] - Math.sin(h) * u, R.E[ii] + v, R.Z[ii] + Math.cos(h) * u]; };
          const a = p(i, k), b = p(i, k + 1), c = p(j, k), d = p(j, k + 1);
          const top = (prof[k][1] + prof[k + 1][1]) / 2;
          let g = 0.30 - top * 0.018 + (k % 2) * 0.015;
          const light = k === 9 && Math.floor(i / 12) % 2 === 0;
          const cc = light ? [1, 0.9, 0.6] : [g, g * 1.01, g * 1.03];
          const lc = lin(cc); pos.push(...a, ...c, ...b, ...b, ...c, ...d); for (let q = 0; q < 6; q++) colr.push(...lc);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
      this.scene.add(new THREE.Mesh(geo, tmat));
      // portal facades with an arch-shaped hole
      for (const [ii, dir] of [[i0, -1], [i1, 1]]) {
        const sh = new THREE.Shape([new THREE.Vector2(-19, -3), new THREE.Vector2(19, -3), new THREE.Vector2(19, 26), new THREE.Vector2(-19, 26)]);
        const hole = new THREE.Path(); hole.moveTo(-5.4, -3); hole.lineTo(-5.4, 3.6); hole.absarc(0, 3.6, 5.4, Math.PI, 0, true); hole.lineTo(5.4, -3); hole.lineTo(-5.4, -3);
        sh.holes.push(hole);
        const geo2 = new THREE.ExtrudeGeometry(sh, { depth: 3, bevelEnabled: false });
        const m = new THREE.Mesh(geo2, rockMat), h = R.H[ii];
        const nL = new THREE.Vector3(-Math.sin(h), 0, Math.cos(h)), t = new THREE.Vector3(Math.cos(h), 0, Math.sin(h));
        const xAx = dir < 0 ? nL : nL.clone().negate(), zAx = dir < 0 ? t.clone().negate() : t;
        m.matrixAutoUpdate = false;
        m.matrix.makeBasis(xAx, new THREE.Vector3(0, 1, 0), zAx).setPosition(R.X[ii], R.E[ii], R.Z[ii]);
        this.scene.add(m);
      }
      // lid over the tunnel so the slot is not visible from above
      const lp = [];
      for (let i = i0; i < i1; i += 4) {
        const j = Math.min(i + 4, i1), q = (ii, u) => { const h = R.H[ii]; return [R.X[ii] - Math.sin(h) * u, R.E[ii] + 24, R.Z[ii] + Math.cos(h) * u]; };
        lp.push(...q(i, -19), ...q(j, -19), ...q(i, 19), ...q(i, 19), ...q(j, -19), ...q(j, 19));
      }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.computeVertexNormals();
      this.scene.add(new THREE.Mesh(lg, new THREE.MeshLambertMaterial({ color: B.rock || '#77756F', side: THREE.DoubleSide, flatShading: true })));
    }
  }

  buildGates() {
    const R = this.R, w = R.gravel ? 2.2 : 3.7;
    for (const [s, fin] of [[3, false], [R.length - 2, true]]) {
      const p = pointAt(R, s, {}), parts = [];
      const nL = [-Math.sin(p.h), Math.cos(p.h)];
      for (const sd of [-1, 1]) parts.push(part(new THREE.BoxGeometry(0.35, 5.2, 0.35), '#2B2F38', M(nL[0] * sd * (w + 1.4), p.e + 2.6, nL[1] * sd * (w + 1.4))));
      const span = 2 * (w + 1.4);
      const cells = 16;
      for (let k = 0; k < cells; k++) {
        const u = -span / 2 + (k + 0.5) * span / cells;
        for (let row = 0; row < 2; row++) {
          const c = fin ? ((k + row) % 2 ? '#111' : '#F4F4F4') : row ? '#FF8A3D' : '#FF9F5E';
          parts.push(part(new THREE.BoxGeometry(span / cells, 0.5, 0.2), c, M(nL[0] * u, p.e + 4.7 + row * 0.5, nL[1] * u, 1, 1, 1, 0, Math.PI / 2 - p.h, 0)));
        }
      }
      const g = merge(parts);
      const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
      mesh.position.set(p.x, 0, p.z);
      this.scene.add(mesh);
    }
  }

  // ---------- simulation ----------
  physics(r, P, dt, cda) {
    const R = this.R, pt = pointAt(R, r.s, this.tmp);
    const grade = pt.g * (this.cfg.difficulty / 100) / 100, th = Math.atan(grade);
    const m = (this.cfg.weight || 75) + 9, crr = R.gravel ? 0.0075 : 0.004;
    for (let k = 0; k < 4; k++) {
      const h = dt / 4, v = r.v;
      const drive = P * 0.976 / Math.max(v, 1.2);
      const res = m * 9.81 * (crr * Math.cos(th) * (v > 0.05 ? 1 : 0) + Math.sin(th)) + 0.5 * 1.2 * 0.32 * cda * v * v;
      r.v = Math.max(0, Math.min(25, v + (drive - res) / (m + 1.2) * h));
      if (P === 0 && r.v < 0.15 && grade >= 0) r.v = 0;
    }
    r.s = Math.min(R.length - 0.5, r.s + r.v * dt);
  }

  step(dt) {
    const R = this.R, cfg = this.cfg, inp = cfg.getInput(), running = cfg.isRunning();
    this.t += dt;
    const ftp = cfg.ftp || 200;
    // draft: who is right in front of whom
    const order = [...this.riders].sort((a, b) => b.s - a.s);
    for (const r of this.riders) {
      let best = 0;
      for (const o of order) {
        if (o === r) continue;
        const gap = o.s - r.s;
        if (gap <= 0.3 || gap > 12) continue;
        const lat = Math.max(0, 1 - Math.max(0, Math.abs(o.lane - r.lane) - 0.35) / 1.1);
        best = Math.max(best, 0.33 * Math.min(1, (12 - gap) / 10.5) * lat);
      }
      r.draft = best;
    }
    // you
    const me = this.me;
    me.P = running ? (inp.power || 0) : 0;
    me.cad = running ? (inp.cadence != null ? inp.cadence : me.P > 0 ? 88 : 0) : 0;
    if (running) this.physics(me, me.P, dt, 1 - me.draft); else me.v = 0;
    // ghosts: tempo set before the ride, adapting to you
    for (const g of this.ghosts) {
      const gap = g.s - me.s, A = cfg.adapt ?? 0.5;
      let f = 1 + 0.035 * Math.sin(this.t * 0.21 + g.ph) + 0.02 * Math.sin(this.t * 0.77 + g.ph * 2);
      if (gap > 25) f *= 1 - A * Math.min(0.22, (gap - 25) / 250);
      if (gap < -12) f *= 1 + A * Math.min(0.15, (-gap - 12) / 250);
      g.P = running ? g.pct / 100 * ftp * f : 0;
      g.cad = running ? 80 + Math.min(20, (g.P / ftp) * 14) : 0;
      if (running) this.physics(g, g.P, dt, 1 - g.draft); else g.v = 0;
      // lanes: tuck in behind whoever is just ahead, otherwise keep own line
      let target = g.baseLane;
      for (const o of order) { const gp = o.s - g.s; if (o !== g && gp > 0.5 && gp < 9) { target = o.lane; break; } }
      if (Math.abs(g.s - me.s) < 2.2 && Math.abs(g.lane - me.lane) < 0.8) target = me.lane + (g.lane > me.lane ? 1 : -1) * 1.0;
      g.laneT = target;
      g.lane += (g.laneT - g.lane) * Math.min(1, dt * 0.7);
    }
    // animation
    for (const r of this.riders) {
      r.crank += r.cad / 60 * Math.PI * 2 * dt;
      const pt = pointAt(R, r.s, this.tmp);
      const curv = (R.H[Math.min(R.N - 1, pt.i + 3)] - R.H[Math.max(0, pt.i - 3)]) / (6 * R.ds);
      const lean = Math.max(-0.35, Math.min(0.35, -curv * r.v * r.v / 9.81));
      const effort = Math.min(1.6, r.P / ftp);
      const sway = Math.sin(r.crank) * (0.025 + 0.05 * effort * effort) * (r.cad > 0 ? 1 : 0);
      r.model.update(r.crank, sway + lean, Math.abs(Math.sin(r.crank)) * 0.01 * effort);
      const nx = -Math.sin(pt.h), nz = Math.cos(pt.h);
      r.model.group.position.set(pt.x + nx * r.lane, pt.e + 0.14, pt.z + nz * r.lane);
      r.model.group.rotation.set(-Math.atan(pt.g / 100), Math.PI / 2 - pt.h, 0, 'YXZ');
      for (const w of r.model.wheels) w.rotation.x -= r.v / 0.335 * dt;
    }
    if (running && !this.finished && me.s >= R.length - 1) { this.finished = true; cfg.onFinish && cfg.onFinish(); }
  }

  updateCamera(dt) {
    const R = this.R, me = this.me, views = [[6.5, 2.4, 0], [14, 5.5, 0], [0, 1.4, 5.5], [40, 26, 0]];
    const [back, up, side] = views[this.view];
    const p = pointAt(R, me.s, this.tmp), pc = pointAt(R, Math.max(0, me.s - back), this.tmp2);
    const nx = -Math.sin(pc.h), nz = Math.cos(pc.h);
    const lateral = side ? -side : me.lane * 0.6;
    const upEff = p.tunnel || pc.tunnel ? Math.min(up, 3.2) : up;
    const want = new THREE.Vector3(pc.x + nx * lateral, Math.max(pc.e, p.e - back * 0.02) + upEff, pc.z + nz * lateral);
    const pa = pointAt(R, me.s + (side ? 0 : 9), {});
    const look = new THREE.Vector3(pa.x - Math.sin(pa.h) * me.lane, pa.e + (side ? 1 : 1.2), pa.z + Math.cos(pa.h) * me.lane);
    if (!this.camInit) { this.camPos.copy(want); this.camLook.copy(look); this.camInit = true; }
    const k = 1 - Math.exp(-dt * 5);
    this.camPos.lerp(want, k); this.camLook.lerp(look, k);
    // never below the terrain
    const ground = terrainAt(R, this.camPos.x, this.camPos.z, {});
    if (!p.tunnel && this.camPos.y < ground + 1.2) this.camPos.y = ground + 1.2;
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
    for (const g of this.ghosts) g.model.label.visible = g.model.group.position.distanceTo(this.camPos) > 10;
    this.sky.position.copy(this.camPos);
    this.sunDisc.position.copy(this.camPos).addScaledVector(this.sunDir, 6500); this.sunDisc.lookAt(this.camPos);
    this.sunGlow.position.copy(this.camPos).addScaledVector(this.sunDir, 6600); this.sunGlow.lookAt(this.camPos);
    this.clouds.position.set(this.camPos.x, 0, this.camPos.z);
    if (this.water) { this.water.position.x = this.camPos.x; this.water.position.z = this.camPos.z; }
    this.focus = { x: p.x, z: p.z };
  }

  frame(dt) {
    dt = Math.min(0.1, dt);
    this.step(dt);
    this.updateCamera(dt);
    this.updateTiles(false);
    this.updateRoads();
    this.renderer.render(this.scene, this.camera);
  }

  start() {
    let last = performance.now();
    this.renderer.setAnimationLoop(() => { const now = performance.now(); this.frame((now - last) / 1000); last = now; });
  }

  resize() {
    const el = this.renderer.domElement.parentElement;
    const w = el.clientWidth || 800, h = el.clientHeight || 500;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  cycleView() { this.view = (this.view + 1) % 4; }

  // state for the HUD and the trainer
  state() {
    const p = pointAt(this.R, this.me.s, {});
    return {
      s: this.me.s, v: this.me.v, grade: p.g, gradeEff: p.g * this.cfg.difficulty / 100, draft: this.me.draft, tunnel: p.tunnel, elev: p.e,
      riders: this.riders.map(r => ({ name: r.name, color: r.color, s: r.s, P: r.P, me: r === this.me, draft: r.draft, pct: r.pct })),
    };
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); });
    this.renderer.dispose();
  }
}

// ---------- 2D helpers for the HUD and route picker ----------
export function drawProfile(cv, R, sMe, others = [], opts = {}) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const lo = R.minE - 10, hi = R.maxE + 10, pad = opts.pad ?? 4;
  const X = s => s / R.length * w, Y = e => h - pad - (e - lo) / (hi - lo) * (h - pad * 2 - (opts.top || 0));
  const step = Math.max(1, Math.floor(R.N / w / 1.5));
  for (let i = 0; i < R.N - step; i += step) {
    const gr = R.G[i], c = gr < 3 ? '#22C55E' : gr < 6 ? '#EAB308' : gr < 9 ? '#F97316' : '#EF4444';
    const x = X(i * R.ds), x2 = X((i + step) * R.ds);
    g.fillStyle = c; g.globalAlpha = sMe != null && i * R.ds > sMe ? 0.45 : 0.9;
    g.beginPath(); g.moveTo(x, h); g.lineTo(x, Y(R.E[i])); g.lineTo(x2 + 0.6, Y(R.E[i + step])); g.lineTo(x2 + 0.6, h); g.fill();
  }
  g.globalAlpha = 1;
  for (const [i0, i1] of R.tunnels) { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(X(i0 * R.ds), 0, X((i1 - i0) * R.ds), h); }
  for (const o of others) { const i = Math.min(R.N - 1, Math.floor(o.s / R.ds)); g.fillStyle = o.color; g.beginPath(); g.arc(X(o.s), Y(R.E[i]) - 4, 4, 0, 7); g.fill(); }
  if (sMe != null) {
    const i = Math.min(R.N - 1, Math.floor(sMe / R.ds));
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(sMe), 0); g.lineTo(X(sMe), h); g.stroke();
    g.fillStyle = '#FF8A3D'; g.beginPath(); g.arc(X(sMe), Y(R.E[i]) - 4, 5.5, 0, 7); g.fill(); g.strokeStyle = '#0A0C10'; g.lineWidth = 2; g.stroke();
  }
}

export function drawMap(cv, R, sMe, others = [], follow = false) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < R.N; i += 10) { x0 = Math.min(x0, R.X[i]); x1 = Math.max(x1, R.X[i]); z0 = Math.min(z0, R.Z[i]); z1 = Math.max(z1, R.Z[i]); }
  let sc = Math.min((w - 16) / (x1 - x0 || 1), (h - 16) / (z1 - z0 || 1)), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  if (follow && sMe != null) { const i = Math.floor(sMe / R.ds); cx = R.X[i]; cz = R.Z[i]; sc = Math.max(sc, Math.min(w, h) / 2600); }
  const P = i => [w / 2 + (R.X[i] - cx) * sc, h / 2 + (R.Z[i] - cz) * sc];
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 4; g.beginPath();
  for (let i = 0; i < R.N; i += 5) { const [x, y] = P(i); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
  if (sMe != null) {
    const n = Math.floor(sMe / R.ds);
    g.strokeStyle = '#FF8A3D'; g.beginPath();
    for (let i = 0; i <= n; i += 5) { const [x, y] = P(i); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
  }
  for (const [i0, i1] of R.tunnels) { g.strokeStyle = '#0A0C10'; g.lineWidth = 3; g.setLineDash([3, 3]); g.beginPath(); for (let i = i0; i <= i1; i += 5) { const [x, y] = P(i); i === i0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); g.setLineDash([]); }
  const [sx, sy] = P(0), [fx, fy] = P(R.N - 1);
  g.fillStyle = '#34D399'; g.beginPath(); g.arc(sx, sy, 4, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.fillRect(fx - 4, fy - 4, 8, 8);
  for (const o of others) { const [x, y] = P(Math.min(R.N - 1, Math.floor(o.s / R.ds))); g.fillStyle = o.color; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill(); }
  if (sMe != null) { const [x, y] = P(Math.min(R.N - 1, Math.floor(sMe / R.ds))); g.fillStyle = '#FF8A3D'; g.strokeStyle = '#0A0C10'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 5.5, 0, 7); g.fill(); g.stroke(); }
}
