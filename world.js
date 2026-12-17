// 3D World mode: low-poly world streamed around the rider, avatar + ghost riders, simple ride physics.
import * as THREE from './vendor/three.module.min.js';
import { terrainAt, groundColor, pointAt, mulberry32, waterAt } from './routes.js';
import { part, merge, M, sceneryGeo, SCALE, CLEAR, TREES, houseGeo, churchGeo, lighthouseGeo, pierGeo, propGeo, cloudGeo, bridgeGeo } from './props.js';
export { drawMap, cycleMapZoom } from './map.js';

// nearR: detailed terrain + scenery; midR: 1 km tiles; farR: view distance
const QUALITY = {
  ultra: { pr: 2.0, nearR: 950, midR: 3400, farR: 8500, nearSeg: 48, scen: 1.15, cap: 13000, ahead: 2600, aa: true, shadow: 4096, shadowR: 140, grass: 18000, grassR: 75, farTrees: 32000, farTreeR: 3400, bloom: true },
  high: { pr: 1.75, nearR: 720, midR: 2600, farR: 6000, nearSeg: 40, scen: 1.0, cap: 8000, ahead: 2000, aa: true, shadow: 2048, shadowR: 90, grass: 9000, grassR: 50, farTrees: 16000, farTreeR: 2300 },
  medium: { pr: 1.4, nearR: 560, midR: 2000, farR: 4300, nearSeg: 30, scen: 0.7, cap: 4500, ahead: 1500, aa: true, shadow: 0, grass: 4500, grassR: 40, farTrees: 8000, farTreeR: 1800 },
  low: { pr: 1.0, nearR: 420, midR: 1500, farR: 3000, nearSeg: 22, scen: 0.45, cap: 2200, ahead: 1000, aa: false, shadow: 0, grass: 1400, grassR: 30, farTrees: 2500, farTreeR: 1200 },
};
const NEAR = 256, FAR = 1024, ULTRA = 4096;
const col = h => new THREE.Color(h);
const lin = c => [Math.pow(c[0], 2.2), Math.pow(c[1], 2.2), Math.pow(c[2], 2.2)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// main colour of each tree type (for distant forests)
const TREE_COL = { spruce: '#2F5E36', snowspruce: '#C9D6DE', round: '#4E8A3A', autumnA: '#D9772B', autumnB: '#B9432B', autumnC: '#D8B33A', umbrella: '#3E6B33',
  palm: '#4C9A3E', acacia: '#6E8A3A', olive: '#8A9A6A', cypress: '#2C4A2C', poplar: '#5A8C3C', juniper: '#4A6338' };
const CONE_TREES = new Set(['spruce', 'snowspruce', 'cypress', 'poplar', 'juniper']);
const GRASS = { spruce: 0.6, leaf: 1, autumn: 0.8, desert: 0.12, canyon: 0.2, alpine: 1, coast: 0.9, gravel: 1, farmland: 1, winter: 0, volcanic: 0.08, tropical: 0.9, savanna: 1, mediterranean: 0.7, lakeside: 1 };
const MEADOW = new Set(['leaf', 'alpine', 'farmland', 'gravel', 'lakeside', 'coast', 'mediterranean', 'spruce']);
const FENCE = { farmland: 'wood', gravel: 'wood', leaf: 'wood', autumn: 'wood', alpine: 'wood', lakeside: 'wood', savanna: 'wood', mediterranean: 'stone', coast: 'stone' };
const SHIRTS = ['#E63946', '#F1C40F', '#2E86DE', '#27AE60', '#F39C12', '#FFFFFF', '#8E44AD', '#E84393', '#00B894', '#FD7E14', '#111111'];

// ---------- shader tweaks ----------
// sway: vertices move with the wind, more the higher they are (trees, grass)
function windify(mat, U, amp) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = U.uTime; sh.uniforms.uWind = U.uWind;
    sh.vertexShader = 'uniform float uTime;\nuniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
{ vec3 ip = instanceMatrix[3].xyz; float hh = max(position.y, 0.0); float ph = ip.x * 0.045 + ip.z * 0.06;
  float sw = (sin(uTime * 1.4 + ph) + 0.4 * sin(uTime * 3.3 + ph * 2.0)) * uWind * ${amp.toFixed(3)} * hh * hh;
  transformed.x += sw; transformed.z += sw * 0.6; }
#endif`);
  };
  mat.customProgramCacheKey = () => 'wind' + amp;
  return mat;
}
// tiling grain on terrain and road (world-space, no UVs needed)
function detailify(mat, tex, road) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uDetail = { value: tex };
    sh.vertexShader = 'varying vec3 vWP;\nvarying vec3 vWN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = 'uniform sampler2D uDetail;\nvarying vec3 vWP;\nvarying vec3 vWN;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{ float dd = distance(vWP, cameraPosition);
${road ? `float g1 = texture2D(uDetail, vWP.xz * 0.7).r; float g2 = texture2D(uDetail, vWP.xz * 0.09).g;
  diffuseColor.rgb *= mix(1.0, (0.8 + 0.4 * g1) * (0.9 + 0.2 * g2), 1.0 - smoothstep(40.0, 300.0, dd));`
    : `float a = texture2D(uDetail, vWP.xz / 5.0).r, b = texture2D(uDetail, vWP.xz / 33.0).g, c = texture2D(uDetail, vWP.xz / 380.0).b;
  diffuseColor.rgb *= mix(1.0, (0.78 + 0.44 * a) * (0.86 + 0.28 * b), 1.0 - smoothstep(50.0, 450.0, dd)) * (0.88 + 0.24 * c);
  float steep = 1.0 - smoothstep(0.55, 0.86, vWN.y);
  float strata = texture2D(uDetail, vec2((vWP.x + vWP.z) * 0.013, vWP.y * 0.09)).g;
  diffuseColor.rgb *= mix(1.0, 0.7 + 0.6 * strata, steep * (1.0 - smoothstep(80.0, 900.0, dd)));`} }`);
  };
  mat.customProgramCacheKey = () => road ? 'droad' : 'dterr';
  return mat;
}
function detailTexture() {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S), r = mulberry32(5);
  const tile = P => { const g = new Float32Array(P * P).map(() => r()), sm = t => t * t * (3 - 2 * t);
    return (u, v) => { const X = u * P, Y = v * P, xi = Math.floor(X), yi = Math.floor(Y), U = sm(X - xi), V = sm(Y - yi);
      const a = g[(yi % P) * P + xi % P], b = g[(yi % P) * P + (xi + 1) % P], c = g[((yi + 1) % P) * P + xi % P], d = g[((yi + 1) % P) * P + (xi + 1) % P];
      return a + (b - a) * U + (c - a) * V + (a - b - c + d) * U * V; }; };
  const chans = [[[16, 0.45], [32, 0.25], [64, 0.18], [128, 0.12]], [[4, 0.5], [8, 0.3], [16, 0.2]], [[2, 0.6], [4, 0.4]]].map(o => o.map(([P, w]) => [tile(P), w]));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = (y * S + x) * 4;
    chans.forEach((oct, c) => { let v = 0; for (const [f, w] of oct) v += f(x / S, y / S) * w; if (c === 0) v = v * 0.85 + r() * 0.15; img.data[k + c] = Math.round(clamp(v, 0, 1) * 255); });
    img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  return t;
}

// water: waves, sky reflection (fresnel), sun glint; ice when frozen
const WATER_VS = `#include <common>
#include <fog_pars_vertex>
varying vec3 vWP;
void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;
const WATER_FS = `uniform float uTime; uniform vec3 uCol; uniform vec3 uSkyTop; uniform vec3 uSkyHor; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uSunI; uniform float uIce; uniform float uOpacity; uniform float uRain;
#include <common>
#include <fog_pars_fragment>
varying vec3 vWP;
vec2 wv(vec2 p, vec2 d, float f, float a, float s) { return d * (a * f * cos(dot(p, d) * f + uTime * s)); }
void main() {
  vec3 V = normalize(cameraPosition - vWP); float dist = length(cameraPosition - vWP);
  float fade = (1.0 - smoothstep(60.0, 1400.0, dist)) * (1.0 - uIce * 0.9);
  vec2 p = vWP.xz;
  vec2 g = wv(p, vec2(0.958, 0.287), 0.21, 0.22, 1.3) + wv(p, vec2(-0.371, 0.928), 0.37, 0.12, 1.9) + wv(p, vec2(0.659, -0.753), 0.83, 0.05, 2.7) + wv(p, vec2(-0.976, -0.217), 1.7, 0.025, 3.6);
  g += uRain * (wv(p, vec2(0.6, 0.8), 3.1, 0.02, 7.0) + wv(p, vec2(-0.8, 0.6), 4.3, 0.015, 9.0));
  vec3 N = normalize(vec3(-g.x * fade, 1.0, -g.y * fade));
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 Rf = reflect(-V, N);
  vec3 sky = mix(uSkyHor, uSkyTop, clamp(Rf.y * 2.5, 0.0, 1.0));
  float spec = pow(max(dot(Rf, uSunDir), 0.0), mix(220.0, 25.0, uIce)) * uSunI * (1.0 - uIce * 0.7);
  vec3 base = uCol * (0.6 + 0.4 * max(dot(N, uSunDir), 0.0));
  vec3 c = mix(base, sky, fres * mix(0.9, 0.3, uIce)) + uSunCol * spec * 1.8;
  gl_FragColor = vec4(c, mix(uOpacity, 1.0, fres * 0.6));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
function waterMat(U, env, color, ice) {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uCol: { value: col(ice ? '#D9E8F0' : color) }, uSkyTop: { value: env.skyTop.clone() }, uSkyHor: { value: env.skyHor.clone() },
      uSunDir: { value: env.sun.clone() }, uSunCol: { value: env.sunCol.clone() }, uSunI: { value: env.sunI }, uIce: { value: ice ? 1 : 0 }, uOpacity: { value: ice ? 1 : 0.9 }, uRain: { value: env.rain ? 1 : 0 },
    }]),
    vertexShader: WATER_VS, fragmentShader: WATER_FS, fog: true, transparent: !ice, side: THREE.DoubleSide,
  });
  m.uniforms.uTime = U.uTime;
  return m;
}

// ---------- light, sky and weather ----------
// tod: morning | day | evening | night; weather: clear | cloudy | fog | rain | snow
function makeEnv(B, tod, weather) {
  const az = new THREE.Vector3(B.sun[0], 0, B.sun[2]).normalize();
  const dirAt = el => az.clone().multiplyScalar(Math.cos(el)).setY(Math.sin(el)).normalize();
  const e = {
    tod, weather, sun: new THREE.Vector3(...B.sun).normalize(), sunCol: col(B.sunColor || '#FFF4E0'), sunI: 1.55,
    hemiSky: col(B.sky[0]).lerp(col('#ffffff'), 0.4), hemiGround: col(B.grass).multiplyScalar(0.6), hemiI: 1.15,
    skyTop: col(B.sky[0]), skyHor: col(B.sky[1]), fog: col(B.fog), cloud: col(B.id === 'volcanic' ? '#E9B79A' : '#FFFFFF'), cloudUnder: col('#C9D3DE'),
    far: B.far * 1.45, fogNear: 160, clouds: B.id === 'desert' || B.id === 'savanna' ? 0.5 : B.id === 'winter' ? 1.5 : 1, night: false, stars: false,
    sunVisible: true, rain: false, snow: false, snowCover: 0, wind: 1, bright: 1,
  };
  if (tod === 'morning') {
    Object.assign(e, { sun: dirAt(0.3), sunCol: col('#FFD6A0'), sunI: 1.3, hemiI: 0.95, bright: 0.85 });
    e.skyTop.lerp(col('#6C98CF'), 0.5); e.skyHor.lerp(col('#F7D7B8'), 0.65); e.fog.lerp(col('#E8D6C8'), 0.55); e.cloud = col('#FFE8D6'); e.cloudUnder = col('#D9B9A8');
  } else if (tod === 'evening') {
    Object.assign(e, { sun: dirAt(0.1), sunCol: col('#FF9A55'), sunI: 1.2, hemiSky: col('#9A90B8'), hemiI: 0.8, bright: 0.7 });
    e.skyTop = col('#3D5996'); e.skyHor = col('#F49A62'); e.fog = col('#D9A088').lerp(col(B.fog), 0.25); e.cloud = col('#FFB088'); e.cloudUnder = col('#8A6A80');
  } else if (tod === 'night') {
    Object.assign(e, { sun: dirAt(0.75), sunCol: col('#A9BEFF'), sunI: 0.75, hemiSky: col('#4A5E96'), hemiGround: col('#1A2033'), hemiI: 1.25, night: true, stars: true, bright: 0.2,
      skyTop: col('#060C22'), skyHor: col('#22305A'), fog: col('#1A2440'), cloud: col('#2B3552'), cloudUnder: col('#151B2B'), far: Math.min(B.far * 1.2, 3400) });
  }
  const greyish = (target, k) => { const g = col(target).multiplyScalar(e.bright); e.skyTop.lerp(g, k); e.skyHor.lerp(g, k * 0.9); e.fog.lerp(g, k * 0.8); };
  if (weather === 'cloudy') { greyish('#9AA4AF', 0.65); e.sunI *= 0.45; e.hemiI *= 1.12; e.clouds = 3; e.cloud = col('#E3E7EC').multiplyScalar(Math.max(0.2, e.bright)); e.cloudUnder = col('#8D96A1').multiplyScalar(Math.max(0.2, e.bright)); e.sunVisible = false; e.wind = 1.6; }
  if (weather === 'fog') { greyish('#C6CDD3', 0.85); e.sunI *= 0.4; e.hemiI *= 1.15; e.far = Math.min(e.far, 400); e.fogNear = 4; e.clouds = 0; e.sunVisible = false; e.wind = 0.5; }
  if (weather === 'rain') { greyish('#76808B', 0.8); e.sunI *= 0.3; e.hemiI *= 1.05; e.far = Math.min(e.far, 1500); e.fogNear = 30; e.clouds = 3.5; e.cloud = col('#8C949D').multiplyScalar(Math.max(0.2, e.bright)); e.cloudUnder = col('#5B636C').multiplyScalar(Math.max(0.2, e.bright)); e.sunVisible = false; e.rain = true; e.wind = 2.2; }
  if (weather === 'snow') { greyish('#D3D9DF', 0.75); e.sunI *= 0.45; e.hemiI *= 1.2; e.far = Math.min(e.far, 1100); e.fogNear = 20; e.clouds = 3; e.cloud = col('#E7EBEF').multiplyScalar(Math.max(0.25, e.bright)); e.cloudUnder = col('#AEB6BF').multiplyScalar(Math.max(0.25, e.bright)); e.sunVisible = false; e.snow = true; e.snowCover = 0.55; e.wind = 1.3; }
  if (e.night) e.sunVisible = weather === 'clear';
  return e;
}

// ---------- instanced pools; one slot = one object, made of one or more meshes ----------
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
class Pool {
  constructor(parts, cap, opts = {}) {
    this.meshes = parts.map(p => {
      const m = new THREE.InstancedMesh(p.geo, p.mat, cap);
      m.frustumCulled = false; m.count = 0; m.userData.tint = p.tint !== false;
      if (m.userData.tint) m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.castShadow = !!opts.shadow; m.receiveShadow = false;
      return m;
    });
    this.free = []; this.used = new Uint8Array(cap); this.cap = cap;
    for (let i = cap - 1; i >= 0; i--) this.free.push(i);
    this.dirty = true;
  }
  addTo(scene) { for (const m of this.meshes) scene.add(m); return this; }
  add(m, c) {
    const s = this.free.pop(); if (s === undefined) return -1;
    this.used[s] = 1;
    for (const me of this.meshes) { me.setMatrixAt(s, m); if (me.userData.tint && c) me.setColorAt(s, c); }
    this.dirty = true; return s;
  }
  set(s, m) { for (const me of this.meshes) me.setMatrixAt(s, m); this.dirty = true; }
  remove(s) { this.used[s] = 0; for (const me of this.meshes) me.setMatrixAt(s, ZERO); this.free.push(s); this.dirty = true; this.sortFree = true; }
  flush() {
    if (!this.dirty) return;
    if (this.sortFree) { this.free.sort((a, b) => b - a); this.sortFree = false; }
    let hi = this.used.length - 1; while (hi >= 0 && !this.used[hi]) hi--;
    for (const me of this.meshes) { me.count = hi + 1; me.instanceMatrix.needsUpdate = true; if (me.instanceColor) me.instanceColor.needsUpdate = true; }
    this.dirty = false;
  }
  set visible(v) { for (const m of this.meshes) m.visible = v; }
}

// text sign texture
const SIGN_TEX = new Map();
function signTexture(text, sub, bg, fg) {
  const key = text + '|' + sub + '|' + bg;
  if (SIGN_TEX.has(key)) return SIGN_TEX.get(key);
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 512, 256);
  x.strokeStyle = fg; x.lineWidth = 12; x.strokeRect(14, 14, 484, 228);
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `800 ${sub ? 86 : 104}px Inter, system-ui, sans-serif`; x.fillText(text, 256, sub ? 104 : 128, 460);
  if (sub) { x.font = '600 50px Inter, system-ui, sans-serif'; x.fillText(sub, 256, 186, 460); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  SIGN_TEX.set(key, t);
  return t;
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
    const pedal = V(x * 1.1, BB.y - Math.sin(ang) * 0.17, BB.z + Math.cos(ang) * 0.17);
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

// ---------- grass and flowers around the camera (wrap-around field) ----------
class Grass {
  constructor(w) {
    this.w = w;
    const q = w.q, B = w.B;
    this.dens = Math.min(1, (GRASS[B.id] || 0) * (1 - w.env.snowCover * 0.5));
    this.n = Math.round(q.grass * Math.min(1, this.dens + 0.2));
    this.nf = MEADOW.has(B.id) && !w.env.snowCover ? Math.round(this.n * 0.1) : 0;
    this.W = q.grassR * 2;
    // both windings, normals up: lit like the ground from every side
    const t0 = propGeo('tuft', B).body, P = t0.attributes.position.array, C = t0.attributes.color.array, n0 = P.length / 3;
    const pos = new Float32Array(P.length * 2), colr = new Float32Array(C.length * 2), nrm = new Float32Array(P.length * 2);
    pos.set(P); colr.set(C);
    for (let t = 0; t < n0; t += 3) for (const [a, b] of [[0, 0], [1, 2], [2, 1]]) { pos.set(P.slice((t + b) * 3, (t + b) * 3 + 3), (n0 + t + a) * 3); colr.set(C.slice((t + b) * 3, (t + b) * 3 + 3), (n0 + t + a) * 3); }
    for (let i = 0; i < n0 * 2; i++) nrm[i * 3 + 1] = 1;
    const tuft = new THREE.BufferGeometry();
    tuft.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tuft.setAttribute('color', new THREE.BufferAttribute(colr, 3)); tuft.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const mat = windify(new THREE.MeshLambertMaterial({ vertexColors: true }), w.U, 0.12);
    this.mesh = new THREE.InstancedMesh(tuft, mat, this.n);
    this.flowers = new THREE.InstancedMesh(propGeo('flower', B).body, windify(new THREE.MeshLambertMaterial({ vertexColors: true }), w.U, 0.25), Math.max(1, this.nf));
    for (const m of [this.mesh, this.flowers]) { m.frustumCulled = false; m.setColorAt(0, new THREE.Color(1, 1, 1)); w.scene.add(m); }
    this.flowers.count = this.nf;
    const r = mulberry32(77), tot = this.n + this.nf;
    this.ox = new Float32Array(tot); this.oz = new Float32Array(tot); this.rs = new Float32Array(tot * 3);
    this.kx = new Int32Array(tot).fill(-1e9); this.kz = new Int32Array(tot).fill(-1e9);
    for (let k = 0; k < tot; k++) { this.ox[k] = r() * this.W; this.oz[k] = r() * this.W; this.rs[k * 3] = r(); this.rs[k * 3 + 1] = r(); this.rs[k * 3 + 2] = r(); }
    this.m = new THREE.Matrix4(); this.qt = new THREE.Quaternion(); this.c = new THREE.Color(); this.info = {}; this.e = new THREE.Euler();
    this.FL = ['#F6F1E3', '#F2D13A', '#B86BD8', '#E8524A', '#5B8DEF', '#FF9F43'].map(h => new THREE.Color(h));
  }
  set visible(v) { this.mesh.visible = v; this.flowers.visible = v && this.nf > 0; }
  update(fx, fz, budget) {
    const W = this.W, x0 = fx - W / 2, z0 = fz - W / 2;
    let done = 0;
    for (let k = 0, tot = this.n + this.nf; k < tot; k++) {
      const kx = Math.ceil((x0 - this.ox[k]) / W), kz = Math.ceil((z0 - this.oz[k]) / W);
      if (kx === this.kx[k] && kz === this.kz[k]) continue;
      if (++done > budget) break;
      this.kx[k] = kx; this.kz[k] = kz;
      this.place(k, this.ox[k] + kx * W, this.oz[k] + kz * W);
    }
    if (done) { for (const m of [this.mesh, this.flowers]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } }
  }
  place(k, x, z) {
    const w = this.w, R = w.R, B = w.B, info = this.info, fl = k >= this.n, idx = fl ? k - this.n : k, mesh = fl ? this.flowers : this.mesh;
    const r0 = this.rs[k * 3], r1 = this.rs[k * 3 + 1], r2 = this.rs[k * 3 + 2];
    const h = terrainAt(R, x, z, info);
    let ok = r0 < (fl ? 1 : this.dens) && info.ad > (R.gravel ? 3.2 : 5.1) && !(info.tunnel && info.ad < 30) && h < R.snowLine - 20;
    if (ok && waterAt(R, x, z, h - 0.2)) ok = false;
    if (ok && R.water && h < R.water.level + 2.5 && B._sand) ok = false;
    if (ok && w.nearHouse(x, z)) ok = false;
    if (!ok) { mesh.setMatrixAt(idx, ZERO); return; }
    const s = fl ? 0.7 + r1 * 0.5 : (0.5 + r1 * 0.5) * (B.id === 'savanna' ? 1.5 : B.id === 'farmland' ? 1.15 : 1);
    this.qt.setFromEuler(this.e.set(0, r2 * 6.28, 0));
    this.m.compose(new THREE.Vector3(x, h - 0.05, z), this.qt, new THREE.Vector3(s, s * (0.35 + r2 * 0.3), s));
    mesh.setMatrixAt(idx, this.m);
    if (fl) this.c.copy(this.FL[Math.floor(r1 * this.FL.length)]);
    else {
      const g = lin(groundColor(R, x, z, h, 0.2, info)), k2 = 1.35 + r1 * 0.5, sn = w.env.snowCover;
      this.c.setRGB(g[0] * k2 * (1 - sn) + 0.9 * sn, g[1] * k2 * (1 - sn) + 0.92 * sn, g[2] * k2 * (1 - sn) + 0.95 * sn);
    }
    mesh.setColorAt(idx, this.c);
  }
}

// ---------- the world ----------
export class World {
  constructor(canvas, route, cfg) {
    this.R = route; this.B = route.biome; this.F = route.F; this.cfg = cfg;
    this.tmp = {}; this.tmp2 = {}; this.mtx = new THREE.Matrix4(); this.qt = new THREE.Quaternion(); this.eu = new THREE.Euler(); this.v3 = new THREE.Vector3(); this.v3b = new THREE.Vector3();
    this.q = Object.assign({}, QUALITY[cfg.quality] || QUALITY.high);
    const q = this.q, B = this.B, R = route;
    this.U = { uTime: { value: 0 }, uWind: { value: 1 } };
    const env = this.env = makeEnv(B, cfg.tod || 'day', cfg.weather || 'clear');
    this.U.uWind.value = env.wind;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: q.aa, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.3;
    this.basePR = Math.min(window.devicePixelRatio || 1, q.pr);
    this.renderer.setPixelRatio(this.basePR);
    this.shadowOn = !!q.shadow && !env.night && env.sunI > 0.6 && cfg.shadows !== false;
    if (this.shadowOn) { const sm = this.renderer.shadowMap; sm.enabled = true; sm.type = q.bloom ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap; sm.autoUpdate = false; }
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 16000);
    this.fogFar = Math.min(env.far, q.farR * 0.92);
    this.scene.fog = new THREE.Fog(env.fog.clone(), env.fogNear, this.fogFar);
    this.scene.background = env.fog.clone();
    this.scene.add(new THREE.HemisphereLight(env.hemiSky, env.hemiGround, env.hemiI));
    const sun = this.sun = new THREE.DirectionalLight(env.sunCol, env.sunI);
    this.sunDir = env.sun.clone();
    sun.position.copy(this.sunDir).multiplyScalar(100); this.scene.add(sun, sun.target);
    if (this.shadowOn) {
      sun.castShadow = true; sun.shadow.mapSize.set(q.shadow, q.shadow);
      const sr = q.shadowR || 80, sc = sun.shadow.camera; sc.left = -sr; sc.right = sr; sc.top = sr; sc.bottom = -sr; sc.near = 1; sc.far = 800;
      sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.6;
    }
    this.detail = detailTexture();
    this.terrainMat = detailify(new THREE.MeshLambertMaterial({ vertexColors: true }), this.detail, false);
    this.roadMat = detailify(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), this.detail, true);
    if (env.rain) this.terrainMat.color.setScalar(0.88);
    this.smat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.treeMat = windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), this.U, 0.035);
    this.winMat = new THREE.MeshBasicMaterial({ color: env.night ? '#FFC870' : env.tod === 'evening' ? '#8C7A62' : '#3F4A55' });
    this.makeSky();
    if (route.water) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(18000, 18000), waterMat(this.U, env, route.water.color, false));
      w.rotation.x = -Math.PI / 2; w.position.y = route.water.level; this.water = w; this.scene.add(w);
    }
    // scenery pools
    this.pools = {};
    for (const t of new Set(B.scenery.map(s => s[0]))) {
      const cap = Math.round(q.cap * (t === 'house' ? 0.06 : t === 'hay' ? 0.2 : 1));
      let parts;
      if (t === 'house') { const g = houseGeo(B); parts = [{ geo: g.body, mat: this.smat }, { geo: g.win, mat: this.winMat, tint: false }]; }
      else parts = [{ geo: sceneryGeo(t, B), mat: TREES.has(t) ? this.treeMat : this.smat }];
      this.pools[t] = new Pool(parts, cap, { shadow: this.shadowOn && t !== 'bush' }).addTo(this.scene);
    }
    // distant forests: one simple shape per tree kind, tinted per instance
    this.farPools = {};
    const fmat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    for (const [t] of B.scenery) if (TREES.has(t)) {
      const kind = CONE_TREES.has(t) ? 'farCone' : 'farBlob';
      if (!this.farPools[kind]) this.farPools[kind] = new Pool([{ geo: propGeo(kind, B).body, mat: fmat }], q.farTrees).addTo(this.scene);
    }
    // props
    const P1 = (type, cap, shadow = false) => new Pool([{ geo: propGeo(type, B).body, mat: this.smat }], cap, { shadow: shadow && this.shadowOn }).addTo(this.scene);
    if (this.F.animals) this.animals = P1(this.F.animals, 420, true);
    const sp = propGeo('spectator', B);
    this.specPool = new Pool([{ geo: sp.body, mat: this.smat }, { geo: sp.rest, mat: this.smat, tint: false }], 1200, { shadow: this.shadowOn }).addTo(this.scene);
    this.kmPool = P1('kmpost', 80);
    if (R.water && ['tropical', 'mediterranean', 'coast'].includes(B.id)) this.umbrellas = P1('beachUmbrella', 500);
    this.tiles = new Map(); this.roads = new Map(); this.focus = { x: R.X[0], z: R.Z[0] };
    this.anim = { turbines: [], boats: [], specs: new Map(), beam: null };
    this.buildTunnels(); this.buildGates(); this.buildFeatures(); this.makeSigns(); this.makeWeather();
    if (q.grass && GRASS[B.id] > 0) this.grass = new Grass(this);
    // riders
    const me = makeRider(cfg.jersey || '#FF8A3D', false);
    this.scene.add(me.group);
    this.me = { model: me, s: 6, v: 0, lane: 1.7, laneT: 1.7, crank: 0, P: 0, cad: 0, draft: 0, name: 'You', color: cfg.jersey || '#FF8A3D' };
    if (this.shadowOn) me.group.traverse(o => { if (o.isMesh) o.castShadow = true; });
    if (env.night) {
      const hl = new THREE.SpotLight('#FFF2D6', 2.8, 80, 0.5, 0.6, 0);
      hl.position.set(0, 1.0, 0.7); hl.target.position.set(0, -0.5, 14);
      me.group.add(hl, hl.target);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: '#FFFFFF' })); lamp.position.set(0, 0.92, 0.6); me.group.add(lamp);
    }
    this.ghosts = (cfg.ghosts || []).map((gh, k) => {
      const m = makeRider(gh.color, true);
      const lb = label(`${gh.name} · ${gh.pct}%`, gh.color); m.group.add(lb); m.label = lb;
      this.scene.add(m.group);
      const lane = [0.6, 2.6, 1.0, 2.2, 1.6][k % 5];
      return { model: m, s: 8 + k * 2.2 + (k % 2) * 1.2, v: 0, lane, laneT: lane, baseLane: lane, crank: k, P: 0, cad: 0, draft: 0, pct: gh.pct, name: gh.name, color: gh.color, ph: k * 1.7 };
    });
    this.riders = [this.me, ...this.ghosts];
    this.t = 0; this.finished = false; this.view = 0; this.frameNo = 0;
    this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3(); this.camInit = false;
    this.perf = { n: 0, fps: 60, t0: performance.now(), level: 0, good: 0, cool: 4 };
    this.resize();
    if (q.bloom) this.setupBloom();
    this.updateTiles(true);
    this.updateRoads();
    if (this.grass) this.grass.update(this.focus.x, this.focus.z, 1e9);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement);
  }

  // houses block grass and trees
  nearHouse(x, z) {
    for (const v of this.F.villages) {
      const dx = x - v.x, dz = z - v.z;
      if (dx * dx + dz * dz > (v.half + v.len + 80) ** 2) continue;
      for (const h of v.houses) if (Math.abs(h.x - x) < h.s * 0.9 && Math.abs(h.z - z) < h.s * 0.9) return true;
      if (v.church && Math.abs(v.church.x - x) < 14 && Math.abs(v.church.z - z) < 14) return true;
    }
    return false;
  }

  makeSky() {
    const env = this.env, R = 9000;
    // per-pixel sky: gradient, horizon haze and a glow around the sun
    const skyMat = new THREE.ShaderMaterial({
      uniforms: { uTop: { value: env.skyTop }, uHor: { value: env.skyHor }, uGround: { value: env.fog }, uSun: { value: env.sun }, uSunCol: { value: env.sunCol.clone().lerp(env.skyHor, 0.25) },
        uGlow: { value: env.sunVisible ? (env.night ? 0.25 : env.tod === 'evening' ? 1.3 : env.tod === 'morning' ? 1.0 : 0.7) : env.weather === 'fog' ? 0 : 0.25 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uGround; uniform vec3 uSun; uniform vec3 uSunCol; uniform float uGlow; varying vec3 vD;
        void main(){ vec3 d = normalize(vD); float y = d.y;
          vec3 c = y > 0.0 ? mix(uHor, uTop, pow(min(1.0, y * 2.2), 0.75)) : mix(uHor, uGround, min(1.0, -y * 10.0));
          c = mix(c, uHor * 1.06, exp(-abs(y) * 18.0) * 0.5);
          float s = max(dot(d, uSun), 0.0);
          c += uSunCol * uGlow * (0.22 * pow(s, 6.0) + 0.45 * pow(s, 48.0) + 0.6 * pow(s, 600.0));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 24), skyMat);
    this.sky.renderOrder = -3; this.scene.add(this.sky);
    const disc = env.night ? '#E9EEFF' : env.sunCol;
    this.sunDisc = new THREE.Mesh(new THREE.CircleGeometry(env.night ? 120 : 190, 32), new THREE.MeshBasicMaterial({ color: disc, fog: false, depthWrite: false }));
    this.sunGlow = new THREE.Mesh(new THREE.CircleGeometry(env.night ? 420 : env.tod === 'evening' ? 1100 : 700, 32), new THREE.MeshBasicMaterial({ color: disc, fog: false, transparent: true, opacity: env.night ? 0.08 : 0.2, depthWrite: false }));
    this.sunDisc.renderOrder = this.sunGlow.renderOrder = -2;
    this.sunDisc.visible = env.sunVisible; this.sunGlow.visible = env.sunVisible && env.night;
    this.scene.add(this.sunGlow, this.sunDisc);
    if (env.stars && env.weather === 'clear') {
      const r = mulberry32(3), p = new Float32Array(1800 * 3);
      for (let k = 0; k < 1800; k++) { const a = r() * Math.PI * 2, y = 0.05 + r() * 0.95, s = Math.sqrt(1 - y * y); p.set([Math.cos(a) * s * 8500, y * 8500, Math.sin(a) * s * 8500], k * 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: '#FFFFFF', size: 1.7, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false }));
      this.stars.renderOrder = -2; this.scene.add(this.stars);
    }
    // clouds: merged per cloud, drifting with the wind
    this.clouds = [];
    const r = mulberry32(this.R.def.seed + 99), heavy = env.clouds >= 3;
    const cm = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, opacity: heavy ? 0.96 : 0.88, depthWrite: false });
    const nC = Math.round(14 * env.clouds);
    for (let k = 0; k < nC; k++) {
      const m = new THREE.Mesh(cloudGeo(r, env.cloud, env.cloudUnder), cm);
      m.scale.setScalar(heavy ? 1.5 + r() : 1);
      m.renderOrder = -1; this.scene.add(m);
      this.clouds.push({ m, bx: (r() - 0.5) * 13000, bz: (r() - 0.5) * 13000, y: (heavy ? 550 : 700) + r() * 600 });
    }
  }

  makeWeather() {
    const env = this.env, q = this.q;
    if (env.rain) {
      const n = this.cfg.quality === 'low' ? 600 : Math.round(1800 * (this.q.scen + 0.2));
      this.rain = { n, off: new Float32Array(n * 3), pos: new Float32Array(n * 6) };
      const r = mulberry32(9);
      for (let k = 0; k < n; k++) this.rain.off.set([(r() - 0.5) * 70, r() * 40 - 12, (r() - 0.5) * 70], k * 3);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.rain.pos, 3));
      this.rain.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#B9C6D3', transparent: true, opacity: 0.5, depthWrite: false }));
      this.rain.mesh.frustumCulled = false; this.scene.add(this.rain.mesh);
    }
    if (env.snow) {
      const n = Math.round(2600 * (this.q.scen + 0.2));
      this.snow = { n, off: new Float32Array(n * 3), pos: new Float32Array(n * 3) };
      const r = mulberry32(11);
      for (let k = 0; k < n; k++) { let x = (r() - 0.5) * 80, z = (r() - 0.5) * 80; if (Math.abs(x) < 2.5 && Math.abs(z) < 2.5) x += 5; this.snow.off.set([x, r() * 40 - 10, z], k * 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.snow.pos, 3));
      const fc = document.createElement('canvas'); fc.width = fc.height = 32; const fx = fc.getContext('2d'), gr = fx.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); fx.fillStyle = gr; fx.fillRect(0, 0, 32, 32);
      this.snow.mesh = new THREE.Points(g, new THREE.PointsMaterial({ color: '#FFFFFF', size: 0.09, map: new THREE.CanvasTexture(fc), transparent: true, opacity: 0.95, depthWrite: false }));
      this.snow.mesh.frustumCulled = false; this.scene.add(this.snow.mesh);
    }
  }

  // ---------- terrain tiles: quadtree, 256 m leaves near the rider up to 8 km roots ----------
  tileNeeded(px, pz) {
    const q = this.q, need = new Map(), K = q.nearR / 1100, ROOT = NEAR << 5;
    const rec = (l, ix, iz) => {
      const size = NEAR << l, cx = (ix + 0.5) * size, cz = (iz + 0.5) * size;
      const dx = Math.max(0, Math.abs(px - cx) - size / 2), dz = Math.max(0, Math.abs(pz - cz) - size / 2), d = Math.hypot(dx, dz);
      if (d > q.farR) return;
      if (l > 0 && d < size * K) { for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) rec(l - 1, ix * 2 + a, iz * 2 + b); return; }
      need.set(`${l}:${ix},${iz}`, { lvl: l, ix, iz, d });
    };
    for (let ix = Math.floor((px - q.farR) / ROOT); ix <= Math.floor((px + q.farR) / ROOT); ix++)
      for (let iz = Math.floor((pz - q.farR) / ROOT); iz <= Math.floor((pz + q.farR) / ROOT); iz++) rec(5, ix, iz);
    return need;
  }

  updateTiles(all) {
    const p = this.focus;
    if (!this.need || all || Math.hypot(p.x - this.needAt.x, p.z - this.needAt.z) > 24) {
      this.need = this.tileNeeded(p.x, p.z); this.needAt = { x: p.x, z: p.z }; this.tilesDirty = true;
      this.todo = [...this.need.entries()].filter(([k]) => !this.tiles.has(k)).sort((a, b) => a[1].d - b[1].d);
    }
    if (this.tilesDirty) this.dropUnneeded();
    const t0 = performance.now();
    let built = 0;
    while (this.todo.length) {
      if (!all && built && performance.now() - t0 > 6) break;
      const [k, t] = this.todo.shift();
      if (!this.need.has(k) || this.tiles.has(k)) continue;
      this.tiles.set(k, this.buildTile(t)); built++;
    }
    if (built) this.dropUnneeded();
    this.tilesDirty = this.todo.length > 0;
    for (const pl of Object.values(this.pools)) pl.flush();
    for (const pl of Object.values(this.farPools)) pl.flush();
    for (const pl of [this.animals, this.umbrellas]) if (pl) pl.flush();
  }

  // drop tiles that are no longer needed once everything overlapping them is built
  dropUnneeded() {
    const need = this.need;
    for (const [k, t] of this.tiles) {
      if (need.has(k)) continue;
      let ok = true, found = false;
      for (let l = t.lvl + 1, ix = t.ix >> 1, iz = t.iz >> 1; l <= 5; l++, ix >>= 1, iz >>= 1) {
        const pk = `${l}:${ix},${iz}`; if (need.has(pk)) { ok = this.tiles.has(pk); found = true; break; }
      }
      if (!found) {
        const st = [[t.lvl, t.ix, t.iz]];
        while (st.length && ok) {
          const [l, ix, iz] = st.pop();
          if (l < t.lvl) { const ck = `${l}:${ix},${iz}`; if (need.has(ck)) { if (!this.tiles.has(ck)) ok = false; continue; } }
          if (l > 0) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) st.push([l - 1, ix * 2 + a, iz * 2 + b]);
        }
      }
      if (ok) this.dropTile(k, t);
    }
  }

  buildTile(t) {
    const size = NEAR << t.lvl, seg = t.lvl === 0 ? this.q.nearSeg : 24, step = size / seg;
    const x0 = t.ix * size, z0 = t.iz * size, R = this.R, n1 = seg + 1, sn = this.env.snowCover;
    const hs = new Float32Array(n1 * n1), infos = new Array(n1 * n1);
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      const info = {}; hs[j * n1 + i] = terrainAt(R, x0 + i * step, z0 + j * step, info); infos[j * n1 + i] = info;
    }
    // heights one step outside the tile, so normals match across tile edges (smooth shading)
    const hAt = (i, j) => (i >= 0 && j >= 0 && i < n1 && j < n1 ? hs[j * n1 + i] : terrainAt(R, x0 + i * step, z0 + j * step));
    const nrm = new Float32Array((n1 * n1 + seg * 4) * 3);
    const nv = n1 * n1 + seg * 4;
    const pos = new Float32Array(nv * 3), colr = new Float32Array(nv * 3), idx = [];
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      const k = j * n1 + i, h = hs[k];
      const hx = hs[j * n1 + Math.min(seg, i + 1)] - hs[j * n1 + Math.max(0, i - 1)];
      const hz = hs[Math.min(seg, j + 1) * n1 + i] - hs[Math.max(0, j - 1) * n1 + i];
      const slope = Math.hypot(hx, hz) / (2 * step);
      const x = x0 + i * step, z = z0 + j * step;
      { const gx = (hAt(i + 1, j) - hAt(i - 1, j)) / (2 * step), gz = (hAt(i, j + 1) - hAt(i, j - 1)) / (2 * step), l = Math.hypot(gx, 1, gz); nrm[k * 3] = -gx / l; nrm[k * 3 + 1] = 1 / l; nrm[k * 3 + 2] = -gz / l; }
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      let c = groundColor(R, x, z, h, slope, infos[k]);
      if (sn) { const a = sn * (1 - smooth(0.5, 1.3, slope)); c = [c[0] + (0.93 - c[0]) * a, c[1] + (0.95 - c[1]) * a, c[2] + (0.97 - c[2]) * a]; }
      const lc = lin(c); colr[k * 3] = lc[0]; colr[k * 3 + 1] = lc[1]; colr[k * 3 + 2] = lc[2];
      if (i < seg && j < seg) { const a = k, b = k + 1, c2 = k + n1, d = k + n1 + 1; idx.push(a, c2, b, b, c2, d); }
    }
    // skirt around the edge hides cracks between tiles of different detail
    const ring = [], drop = 6 + size * 0.03;
    for (let i = 0; i < seg; i++) ring.push(i);
    for (let j = 0; j < seg; j++) ring.push(j * n1 + seg);
    for (let i = seg; i > 0; i--) ring.push(seg * n1 + i);
    for (let j = seg; j > 0; j--) ring.push(j * n1);
    ring.forEach((k, r) => {
      const v = n1 * n1 + r;
      pos.set([pos[k * 3], pos[k * 3 + 1] - drop, pos[k * 3 + 2]], v * 3);
      nrm.set([nrm[k * 3], nrm[k * 3 + 1], nrm[k * 3 + 2]], v * 3);
      colr.set([colr[k * 3] * 0.8, colr[k * 3 + 1] * 0.8, colr[k * 3 + 2] * 0.8], v * 3);
    });
    for (let r = 0; r < ring.length; r++) {
      const a = ring[r], b = ring[(r + 1) % ring.length], a2 = n1 * n1 + r, b2 = n1 * n1 + (r + 1) % ring.length;
      idx.push(a, a2, b, b, a2, b2, a, b, a2, b, b2, a2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colr, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setIndex(idx); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.terrainMat);
    mesh.receiveShadow = this.shadowOn && t.lvl === 0;
    this.scene.add(mesh);
    const tile = { lvl: t.lvl, ix: t.ix, iz: t.iz, mesh, slots: [] };
    if (t.lvl === 0) this.scatter(tile, x0, z0, t.d);
    else if (t.lvl <= 2 && t.d < this.q.farTreeR) this.scatterFar(tile, x0, z0, size);
    return tile;
  }

  treeOk(type, x, z, h, info, rr, rs) {
    const R = this.R, B = this.B;
    if (info.ad < (CLEAR[type] || 9) + 2) return false;
    if (info.tunnel && info.ad < 40) return false;
    if (waterAt(R, x, z, h - (type === 'palm' ? 0.8 : 2))) return false;
    if (R.water && B._sand && h < R.water.level + 3 && type !== 'palm') return false;
    if (Math.min(1, Math.max(0.04, 0.3 + info.forest * 2.4)) < rr) return false;
    if (B.treeline && h > B.treeline + rs * 200) return false;
    if (h > R.snowLine - 40 && !B.snowAll) return false;
    return true;
  }

  scatter(tile, x0, z0, dist = 0) {
    const R = this.R, B = this.B, F = this.F, rnd = mulberry32((tile.ix * 73856093) ^ (tile.iz * 19349663) ^ R.def.seed);
    const m = this.mtx, q = this.qt, e = this.eu, c = new THREE.Color(), info = {};
    const area = NEAR * NEAR;
    for (const [type, dens] of B.scenery) {
      const pool = this.pools[type]; if (!pool) continue;
      // thinner further out (distant tiles also get simple far trees)
      const thin = TREES.has(type) ? clamp(1.25 - dist / this.q.nearR, 0.3, 1) : 1;
      const cnt = Math.round(dens * area * this.q.scen * (TREES.has(type) ? 2 : 1) * thin);
      for (let k = 0; k < cnt; k++) {
        const x = x0 + rnd() * NEAR, z = z0 + rnd() * NEAR, rr = rnd(), rs = rnd(), rc = rnd();
        const h = terrainAt(R, x, z, info);
        if (TREES.has(type)) { if (!this.treeOk(type, x, z, h, info, rr, rs)) continue; }
        else {
          if (info.ad < (CLEAR[type] || 9) || (info.tunnel && info.ad < 40) || waterAt(R, x, z, h - 1)) continue;
          if (type === 'house' && info.ad > 160) continue;
        }
        if (this.nearHouse(x, z) || this.nearVillage(x, z, info)) continue;
        const [s0, s1] = SCALE[type] || [1, 2], s = s0 + (s1 - s0) * rs;
        e.set(type === 'rock' ? rr * 0.6 : 0, rr * Math.PI * 2, 0);
        if (type === 'house') { const pt = pointAt(R, info.i * R.ds, this.tmp2); e.set(0, Math.PI / 2 - pt.h + (rr > 0.5 ? 0 : Math.PI), 0); }
        q.setFromEuler(e);
        m.compose(this.v3.set(x, h - (type === 'house' ? 0.5 : 0.15), z), q, this.v3b.set(s, s * (type === 'rock' ? 0.8 + rc * 0.6 : 1), s));
        const v = 0.82 + rc * 0.3; c.setRGB(v, v, v);
        const slot = pool.add(m, c);
        if (slot >= 0) tile.slots.push([pool, slot]);
      }
    }
    // grazing herds
    if (this.animals && rnd() < 0.55) {
      for (let tries = 0; tries < 6; tries++) {
        const cx = x0 + rnd() * NEAR, cz = z0 + rnd() * NEAR, h0 = terrainAt(R, cx, cz, info);
        if (info.ad < 30 || info.forest > 0.02 || waterAt(R, cx, cz, h0 - 1) || h0 > R.snowLine - 60 || (B.treeline && h0 > B.treeline + 250) || this.nearVillage(cx, cz, info)) continue;
        const n = 3 + Math.floor(rnd() * 7), sheep = F.animals === 'sheep';
        for (let k = 0; k < n; k++) {
          const x = cx + (rnd() - 0.5) * 30, z = cz + (rnd() - 0.5) * 30, h = terrainAt(R, x, z, info);
          if (info.ad < 20 || waterAt(R, x, z, h - 0.5)) continue;
          q.setFromEuler(e.set(0, rnd() * 6.28, 0));
          m.compose(this.v3.set(x, h - 0.05, z), q, this.v3b.setScalar(sheep ? 0.9 + rnd() * 0.3 : 1 + rnd() * 0.15));
          const k2 = rnd();
          if (sheep) c.setRGB(0.95 + k2 * 0.05, 0.93, 0.88); else if (k2 < 0.4) c.set('#FFFFFF'); else if (k2 < 0.75) c.set('#8B5A3C'); else c.set('#3A3330');
          const slot = this.animals.add(m, c); if (slot >= 0) tile.slots.push([this.animals, slot]);
        }
        break;
      }
    }
    // beach umbrellas
    if (this.umbrellas) {
      const UC = ['#E63946', '#F1C40F', '#2E86DE', '#FFFFFF', '#00B894', '#FF9F43'];
      for (let k = 0; k < 40; k++) {
        const x = x0 + rnd() * NEAR, z = z0 + rnd() * NEAR, h = terrainAt(R, x, z, info);
        if (h < R.water.level + 0.6 || h > R.water.level + 2.6 || info.ad < 10) continue;
        q.setFromEuler(e.set((rnd() - 0.5) * 0.2, rnd() * 6.28, 0)); m.compose(this.v3.set(x, h - 0.2, z), q, this.v3b.setScalar(1));
        c.set(UC[Math.floor(rnd() * UC.length)]);
        const slot = this.umbrellas.add(m, c); if (slot >= 0) tile.slots.push([this.umbrellas, slot]);
      }
    }
  }

  nearVillage(x, z, info) {
    for (const v of this.F.villages) if (Math.abs(info.i - v.i) * this.R.ds < v.half + 40 && info.ad < 75) return true;
    return false;
  }

  // simple trees on mid-distance tiles so far hills are forested too
  scatterFar(tile, x0, z0, size) {
    const R = this.R, B = this.B, rnd = mulberry32((tile.ix * 9301 + tile.lvl * 49297) ^ (tile.iz * 233280) ^ R.def.seed);
    const m = this.mtx, q = this.qt, e = this.eu, c = new THREE.Color(), info = {};
    const f = 0.3 * this.q.scen / (1 << (tile.lvl - 1));
    for (const [type, dens] of B.scenery) {
      if (!TREES.has(type)) continue;
      const pool = this.farPools[CONE_TREES.has(type) ? 'farCone' : 'farBlob']; if (!pool) continue;
      const cnt = Math.round(dens * size * size * 2 * f), base = col(TREE_COL[type] || '#3E6B33');
      const [s0, s1] = SCALE[type] || [6, 10], slim = type === 'cypress' || type === 'poplar' ? 0.38 : 1;
      for (let k = 0; k < cnt; k++) {
        const x = x0 + rnd() * size, z = z0 + rnd() * size, rr = rnd(), rs = rnd();
        const h = terrainAt(R, x, z, info);
        if (!this.treeOk(type, x, z, h, info, rr, rs)) continue;
        const s = (s0 + (s1 - s0) * rs) * (1 << (tile.lvl - 1)) ** 0.25;
        q.setFromEuler(e.set(0, rr * 6.28, 0));
        m.compose(this.v3.set(x, h - 0.3, z), q, this.v3b.set(s * slim, s, s * slim));
        const v = 0.85 + rnd() * 0.3; c.copy(base).multiplyScalar(v);
        const slot = pool.add(m, c);
        if (slot < 0) return;
        tile.slots.push([pool, slot]);
      }
    }
  }

  dropTile(k, tile) {
    this.scene.remove(tile.mesh); tile.mesh.geometry.dispose();
    for (const [pool, slot] of tile.slots) pool.remove(slot);
    this.tiles.delete(k);
  }

  // ---------- road chunks: road, verges, fences, barriers, spectators, signs ----------
  updateRoads() {
    const R = this.R, CH = 200, i = Math.floor(this.me.s / R.ds);
    const a = Math.max(0, Math.floor((i - 200) / CH)), b = Math.min(Math.floor((R.N - 2) / CH), Math.floor((i + this.q.ahead / R.ds) / CH));
    let built = 0;
    for (let c = a; c <= b; c++) if (!this.roads.has(c)) {
      if (built && this.camInit) break;
      this.roads.set(c, this.buildRoad(c * CH, Math.min(R.N - 1, (c + 1) * CH), c)); built++;
    }
    for (const [c, ch] of this.roads) if (c < a || c > b) {
      for (const m of ch.meshes) { this.scene.remove(m); m.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o !== m) [].concat(o.material).forEach(x => x.dispose()); }); }
      for (const [pool, slot] of ch.slots) pool.remove(slot);
      this.anim.specs.delete(c);
      this.roads.delete(c);
    }
    this.specPool.flush(); this.kmPool.flush();
  }

  buildRoad(i0, i1, chunk) {
    const R = this.R, B = this.B, F = this.F, gr = R.gravel, w = gr ? 2.2 : 3.7;
    const pos = [], colr = [], meshes = [], slots = [], specs = [];
    const tone = (B.roadTone || 1) * (this.env.rain ? 0.72 : 1);
    const asph = [0.2 * tone, 0.21 * tone, 0.23 * tone], white = [0.92, 0.92, 0.9];
    const rnd = mulberry32(i0 + 7);
    const quad = (a, b, c, d, ca, cb = ca) => {
      pos.push(...a, ...c, ...b, ...b, ...c, ...d);
      const la = lin(ca), lb = lin(cb);
      colr.push(...la, ...lb, ...la, ...la, ...lb, ...lb);
    };
    const P = (i, u, dy = 0) => { const h = R.H[i]; const crown = gr || Math.abs(u) > w ? 0 : 0.06 * (1 - (u / w) ** 2); return [R.X[i] - Math.sin(h) * u, R.E[i] + 0.14 + crown + dy, R.Z[i] + Math.cos(h) * u]; };
    // a small upright box (fence post) at road point i, lateral u
    const post = (i, u, hw, hgt, c, y0 = 0) => {
      const h = R.H[i], [x, y, z] = P(i, u, y0), tx = Math.cos(h) * hw, tz = Math.sin(h) * hw, nx = -Math.sin(h) * hw, nz = Math.cos(h) * hw;
      const cs = [[x - tx - nx, z - tz - nz], [x + tx - nx, z + tz - nz], [x + tx + nx, z + tz + nz], [x - tx + nx, z - tz + nz]];
      for (let k = 0; k < 4; k++) { const [ax, az] = cs[k], [bx, bz] = cs[(k + 1) % 4]; quad([ax, y - 0.3, az], [ax, y + hgt, az], [bx, y - 0.3, bz], [bx, y + hgt, bz], c); }
      quad([cs[0][0], y + hgt, cs[0][1]], [cs[1][0], y + hgt, cs[1][1]], [cs[3][0], y + hgt, cs[3][1]], [cs[2][0], y + hgt, cs[2][1]], c);
    };
    const strips = gr ? [[-w, -w * 0.4], [-w * 0.4, w * 0.4], [w * 0.4, w]] : [[-w, -w + 0.16], [-w + 0.16, -0.07], [-0.07, 0.07], [0.07, w - 0.16], [w - 0.16, w]];
    const railSide = R.water ? R.water.side : -1;
    const inBridge = i => F.bridges.some(b => i >= b.i0 - 2 && i <= b.i1 + 2);
    const inVillage = i => F.villages.some(v => Math.abs(i - v.i) * R.ds < v.half + 25);
    const nearTunnel = i => R.tunnels.some(([a, b]) => i > a - 15 && i < b + 15);
    const drops = new Map();
    const dropAt = (i, sd) => {
      const k = Math.max(0, Math.min(R.N - 1, Math.round(i / 6) * 6)), key = k * 2 + (sd > 0 ? 1 : 0);
      if (!drops.has(key)) { const p = P(k, sd * (w + 7)); drops.set(key, R.E[k] - terrainAt(R, p[0], p[2]) > 2.6); }
      return drops.get(key);
    };
    const fence = FENCE[B.id];
    for (let i = i0; i < i1; i++) {
      const s = i * R.ds, tun = R.T[i], bridge = inBridge(i), vil = inVillage(i);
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
      if (tun || bridge) continue;
      for (const sd of [-1, 1]) {
        const barrier = (B.rail && sd === railSide) || dropAt(i - 6, sd) || dropAt(i, sd) || dropAt(i + 6, sd);
        if (barrier) {
          const u = sd * (w + 0.7);
          quad(P(i, u, 0.5), P(i, u, 0.78), P(i + 1, u, 0.5), P(i + 1, u, 0.78), [0.78, 0.8, 0.82]);
          if (i % 2 === 0) post(i, u + sd * 0.05, 0.05, 0.62, [0.45, 0.46, 0.48]);
        } else if (fence && !vil && !nearTunnel(i) && R.noise(s / 260 + sd * 5.3, 3.3) > -0.08 && !(B.treeline && R.E[i] > B.treeline + 150)) {
          const u = sd * (w + 2.6);
          if (fence === 'wood') {
            if (i % 3 === 0) post(i, u, 0.07, 1.1, [0.42, 0.32, 0.22]);
            for (const y of [0.45, 0.9]) quad(P(i, u, y), P(i, u, y + 0.09), P(i + 1, u, y), P(i + 1, u, y + 0.09), [0.5, 0.39, 0.27]);
          } else {
            const v = 0.85 + (Math.floor(i / 2) * 7919 % 13) / 13 * 0.25, sc = [0.62 * v, 0.6 * v, 0.56 * v];
            const ua = u - sd * 0.3, ub = u + sd * 0.3;
            quad(P(i, ua, -0.3), P(i, ua, 0.75), P(i + 1, ua, -0.3), P(i + 1, ua, 0.75), sc);
            quad(P(i, ub, -0.3), P(i, ub, 0.75), P(i + 1, ub, -0.3), P(i + 1, ub, 0.75), sc);
            quad(P(i, ua, 0.75), P(i, ub, 0.75), P(i + 1, ua, 0.75), P(i + 1, ub, 0.75), sc.map(x => x * 1.1));
          }
        }
      }
      if (B.poles && i % 20 === 0) {
        for (const sd of [-1, 1]) {
          const u = sd * (w + 1.4), base = P(i, u, -0.1), h = R.H[i];
          for (let k = 0; k < 4; k++) {
            const y0 = k * 0.45, y1 = y0 + 0.45, cc = k % 2 ? [0.1, 0.1, 0.1] : [0.95, 0.45, 0.1];
            const dx = Math.cos(h) * 0.05, dz = Math.sin(h) * 0.05;
            quad([base[0] - dx, base[1] + y0, base[2] - dz], [base[0] - dx, base[1] + y1, base[2] - dz], [base[0] + dx, base[1] + y0, base[2] + dz], [base[0] + dx, base[1] + y1, base[2] + dz], cc);
          }
        }
      }
      // km posts
      if (i > 1 && Math.floor(s / 1000) > Math.floor((s - R.ds) / 1000)) {
        const p = P(i, w + 1.3, -0.14);
        this.qt.setFromEuler(this.eu.set(0, Math.PI / 2 - R.H[i], 0));
        this.mtx.compose(this.v3.set(p[0], p[1], p[2]), this.qt, this.v3b.setScalar(1));
        const sl = this.kmPool.add(this.mtx); if (sl >= 0) slots.push([this.kmPool, sl]);
      }
      // spectators on climbs, near summits and at the finish
      if (i % 2 === 0) {
        let pr = 0;
        if (R.G[i] > 6) pr = 0.06 + Math.min(0.22, (R.G[i] - 6) * 0.05);
        if (F.summits.some(sm => i <= sm.i + 20 && sm.i - i < 500)) pr += 0.35;
        if (i > R.N - 100) pr = 0.85;
        if (vil && Math.abs(i - F.villages.find(v => Math.abs(i - v.i) * R.ds < v.half + 25).i) < 20) pr = 0.5;
        if (pr && rnd() < pr) for (const sd of [-1, 1]) {
          if (rnd() > 0.65) continue;
          const u = sd * (w + 1.7 + rnd() * 3.4), p = P(i, u), h = R.H[i];
          const y = Math.max(terrainAt(R, p[0], p[2]), R.E[i] - 1.5);
          const yaw = Math.atan2(Math.sin(h) * sd, -Math.cos(h) * sd) + (rnd() - 0.5) * 0.6, sc = 0.92 + rnd() * 0.16;
          this.qt.setFromEuler(this.eu.set(0, yaw, 0));
          this.mtx.compose(this.v3.set(p[0], y, p[2]), this.qt, this.v3b.setScalar(sc));
          const sl = this.specPool.add(this.mtx, col(SHIRTS[Math.floor(rnd() * SHIRTS.length)]));
          if (sl >= 0) { slots.push([this.specPool, sl]); specs.push({ sl, x: p[0], y, z: p[2], yaw, sc, ph: rnd() * 6, i }); }
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    const road = new THREE.Mesh(geo, this.roadMat); road.receiveShadow = this.shadowOn;
    this.scene.add(road); meshes.push(road);
    for (const sg of this.signs) if (sg.i >= i0 && sg.i < i1) { const m = this.makeSign(sg); this.scene.add(m); meshes.push(m); }
    this.anim.specs.set(chunk, specs);
    return { meshes, slots };
  }

  // ---------- signs ----------
  makeSigns() {
    const R = this.R, F = this.F, L = R.length, sg = [], at = s => Math.max(2, Math.min(R.N - 3, Math.round(s / R.ds)));
    const imp = !!this.cfg.imperial, UN = imp ? 1609.344 : 1000, un = imp ? 'mi' : 'km';
    for (let k = 5; k * UN < L - 1500; k += 5) sg.push({ i: at(k * UN), text: `${k} ${un}`, bg: '#1F6F43', fg: '#FFFFFF' });
    for (const k of imp ? [10, 5, 2, 1] : [20, 10, 5, 2]) if (L > k * UN + 1500) sg.push({ i: at(L - k * UN), text: `${k} ${un}`, sub: 'to go', bg: '#F4F4F2', fg: '#1A1D24' });
    if (L > 2500) sg.push({ i: at(L - 1000), banner: true, text: '1 km', sub: 'flamme rouge', bg: '#C8322A', fg: '#FFFFFF' });
    for (const v of F.villages) {
      sg.push({ i: at(v.i * R.ds - v.half - 30), text: v.name, bg: '#F2C230', fg: '#1A1D24' });
      sg.push({ i: at(v.i * R.ds + 12), side: true, text: '←  ' + v.name + ' center', bg: '#FFFFFF', fg: '#1A1D24', small: true });
    }
    for (const s of F.summits) {
      sg.push({ i: at(s.i * R.ds - (imp ? 402 : 500)), text: imp ? '¼ mi' : '500 m', sub: 'to the summit', bg: '#F4F4F2', fg: '#1A1D24' });
      sg.push({ i: s.i, banner: true, text: imp ? `Summit ${Math.round(s.e * 3.28084)} ft` : `Summit ${Math.round(s.e)} m`, bg: '#1A1D24', fg: '#FFD43B' });
    }
    this.signs = sg;
  }
  makeSign(sg) {
    const R = this.R, w = R.gravel ? 2.2 : 3.7, h = R.H[sg.i], g = new THREE.Group();
    const tex = signTexture(sg.text, sg.sub || '', sg.bg, sg.fg);
    const face = new THREE.MeshLambertMaterial({ map: tex }), back = new THREE.MeshLambertMaterial({ color: '#7C828A' });
    const postM = new THREE.MeshLambertMaterial({ color: '#8C9198' });
    if (sg.banner) {
      const span = 2 * (w + 2.2);
      const board = new THREE.Mesh(new THREE.BoxGeometry(span, 1.5, 0.12), [back, back, back, back, face, face]); board.position.set(0, 5.2, 0); g.add(board);
      for (const sd of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.22, 6, 0.22), postM); p.position.set(sd * span / 2, 3, 0); g.add(p); }
      g.position.set(R.X[sg.i], R.E[sg.i], R.Z[sg.i]);
    } else {
      const W = sg.small ? 2.2 : 2.6, H = W / 2;
      const board = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.08), [back, back, back, back, face, back]); board.position.set(0, 1.6 + H / 2, 0); g.add(board);
      for (const x of [-W * 0.35, W * 0.35]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.7 + H, 0.09), postM); p.position.set(x, (1.7 + H) / 2, -0.06); g.add(p); }
      const u = (sg.side ? -1 : 1) * (w + 2.4), x = R.X[sg.i] - Math.sin(h) * u, z = R.Z[sg.i] + Math.cos(h) * u;
      g.position.set(x, Math.max(R.E[sg.i] - 0.6, terrainAt(R, x, z)), z);
    }
    g.rotation.y = Math.PI / 2 - h + Math.PI;
    return g;
  }

  // ---------- once per route: water, bridges, villages, landmarks ----------
  buildFeatures() {
    const R = this.R, F = this.F, B = this.B, env = this.env, sc = this.scene, w = R.gravel ? 2.2 : 3.7, boats = [...F.boats];
    const riverCol = B.id === 'alpine' || B.id === 'lakeside' ? '#3F93A8' : B.id === 'canyon' ? '#3E8E86' : '#356F8E';
    const wm = waterMat(this.U, env, riverCol, F.frozen);
    for (const rv of F.rivers) {
      const pos = [], idx = [];
      for (let j = 0; j < rv.n; j++) {
        const a = Math.max(0, j - 1), b = Math.min(rv.n - 1, j + 1), dx = rv.X[b] - rv.X[a], dz = rv.Z[b] - rv.Z[a], l = Math.hypot(dx, dz) || 1;
        const hw = rv.W[j] / 2 + 2.5, nx = -dz / l * hw, nz = dx / l * hw;
        pos.push(rv.X[j] + nx, rv.S[j], rv.Z[j] + nz, rv.X[j] - nx, rv.S[j], rv.Z[j] - nz);
        if (j) { const k = j * 2; idx.push(k - 2, k - 1, k, k, k - 1, k + 1); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      sc.add(new THREE.Mesh(g, wm));
    }
    const lm = waterMat(this.U, env, B.id === 'spruce' ? '#2B5E78' : '#2F6F96', F.frozen);
    for (const L of F.lakes) {
      const pos = [L.x, L.level, L.z], idx = [], n = 48;
      for (let k = 0; k <= n; k++) {
        const a = k / n * Math.PI * 2, f = (a / (Math.PI * 2)) * 32, i = Math.floor(f) % 32, t = f - Math.floor(f);
        const rr = (L.rt[i] * (1 - t) + L.rt[(i + 1) % 32] * t) * 1.05 + 4;
        pos.push(L.x + Math.cos(a) * rr, L.level, L.z + Math.sin(a) * rr);
        if (k) idx.push(0, k + 1, k);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      sc.add(new THREE.Mesh(g, lm));
    }
    for (const br of F.bridges) {
      const m = new THREE.Mesh(bridgeGeo(R, br), this.smat); m.castShadow = m.receiveShadow = this.shadowOn; sc.add(m);
    }
    // villages
    const nh = F.villages.reduce((a, v) => a + v.houses.length, 0);
    if (nh) {
      const hg = houseGeo(B);
      const hp = new Pool([{ geo: hg.body, mat: this.smat }, { geo: hg.win, mat: this.winMat, tint: false }], nh, { shadow: this.shadowOn }).addTo(sc);
      const lampG = propGeo('lamp', B), bulbMat = new THREE.MeshBasicMaterial({ color: env.night ? '#FFE7B0' : '#D5D9DE' });
      const lamps = new Pool([{ geo: lampG.body, mat: this.smat, tint: false }, { geo: lampG.bulb, mat: bulbMat, tint: false }], 400).addTo(sc);
      const glows = env.night ? new Pool([{ geo: new THREE.CircleGeometry(7, 20).rotateX(-Math.PI / 2), mat: new THREE.MeshBasicMaterial({ color: '#FFB65C', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }), tint: false }], 400).addTo(sc) : null;
      const mail = new Pool([{ geo: propGeo('mailbox', B).body, mat: this.smat }], 300).addTo(sc);
      const bench = new Pool([{ geo: propGeo('bench', B).body, mat: this.smat }], 60).addTo(sc);
      const WALLS = ['#FFFFFF', '#FFF2DC', '#FFE6D0', '#F0F4FF', '#FFF6CF', '#EEF8EA', '#FFE0E0'];
      const m = this.mtx, q = this.qt, e = this.eu, c = new THREE.Color();
      const put = (pool, x, y, z, yaw, s = 1, color) => { q.setFromEuler(e.set(0, yaw, 0)); m.compose(this.v3.set(x, y, z), q, this.v3b.setScalar(s)); pool.add(m, color); };
      for (const v of F.villages) {
        const rv = mulberry32(v.i + 5);
        for (const hs of v.houses) {
          const y = terrainAt(R, hs.x, hs.z);
          c.set(WALLS[Math.floor(rv() * WALLS.length)]);
          put(hp, hs.x, y - 0.4, hs.z, hs.rot, hs.s, c);
          if (!hs.side && !hs.row && rv() < 0.45) {
            const u = hs.sd * (w + 1.2), i = hs.i, x = R.X[i] - Math.sin(R.H[i]) * u, z = R.Z[i] + Math.cos(R.H[i]) * u;
            c.set(['#C8322A', '#2E86DE', '#F1C40F', '#27AE60'][Math.floor(rv() * 4)]);
            put(mail, x, R.E[i], z, Math.PI / 2 - R.H[i] + (hs.sd > 0 ? Math.PI / 2 : -Math.PI / 2), 1, c);
          }
        }
        if (v.church) {
          const g = churchGeo(B), y = terrainAt(R, v.church.x, v.church.z) - 1;
          for (const [geo, mat] of [[g.body, this.smat], [g.win, this.winMat]]) {
            const cm = new THREE.Mesh(geo, mat); cm.position.set(v.church.x, y, v.church.z); cm.rotation.y = v.church.rot; cm.castShadow = this.shadowOn; sc.add(cm);
          }
          for (const k of [-1, 1]) { const bx = v.church.x + k * 7, bz = v.church.z + 9; put(bench, bx, terrainAt(R, bx, bz), bz, v.church.rot + Math.PI, 1, c.set('#FFFFFF')); }
        }
        for (let s = -v.half; s <= v.half; s += 30) {
          const i = Math.max(0, Math.min(R.N - 1, v.i + Math.round(s / R.ds))), h = R.H[i], sd = 1;
          const u = sd * (w + 1.5), x = R.X[i] - Math.sin(h) * u, z = R.Z[i] + Math.cos(h) * u;
          const yaw = Math.atan2(Math.sin(h) * sd, -Math.cos(h) * sd);
          put(lamps, x, R.E[i], z, yaw);
          if (glows) put(glows, x + Math.sin(yaw) * 1.3, R.E[i] + 0.22, z + Math.cos(yaw) * 1.3, 0);
        }
        // side road through the village
        const pos = [], colr = [], rc = lin(R.gravel ? [0.55, 0.45, 0.32] : [0.24, 0.25, 0.27]);
        for (const sg of [1, -1]) {
          let prev = null;
          for (let t = 6; t <= v.len; t += 4) {
            const cx = v.x + v.dx * t * sg, cz = v.z + v.dz * t * sg, y = terrainAt(R, cx, cz) + 0.12, nx = -v.dz * 2.8, nz = v.dx * 2.8;
            const cur = [[cx + nx, y, cz + nz], [cx - nx, y, cz - nz]];
            if (prev) { pos.push(...prev[0], ...cur[0], ...prev[1], ...prev[1], ...cur[0], ...cur[1]); for (let k = 0; k < 6; k++) colr.push(...rc); }
            prev = cur;
          }
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); g.computeVertexNormals();
        const srm = new THREE.Mesh(g, this.roadMat); srm.receiveShadow = this.shadowOn; sc.add(srm);
        if (v.pier) {
          const pm = new THREE.Mesh(pierGeo(v.pier.len), this.smat); pm.position.set(v.pier.x, v.pier.level + 0.8, v.pier.z); pm.rotation.y = Math.atan2(v.pier.dx, v.pier.dz); sc.add(pm);
          for (const k of [-1, 1]) boats.push({ x: v.pier.x + v.pier.dx * 25 - v.pier.dz * 5 * k, z: v.pier.z + v.pier.dz * 25 + v.pier.dx * 5 * k, level: v.pier.level, rot: Math.atan2(v.pier.dx, v.pier.dz), sail: k > 0, ph: k * 2, small: k < 0 });
        }
      }
      for (const p of [hp, lamps, glows, mail, bench]) if (p) p.flush();
    }
    // wind turbines
    if (F.turbines.length) {
      const tw = new Pool([{ geo: propGeo('turbine', B).body, mat: this.smat, tint: false }], F.turbines.length).addTo(sc);
      const rot = new Pool([{ geo: propGeo('rotor', B).body, mat: this.smat, tint: false }], F.turbines.length).addTo(sc);
      for (const t of F.turbines) {
        this.qt.setFromEuler(this.eu.set(0, t.rot, 0)); this.mtx.compose(this.v3.set(t.x, t.h - 2, t.z), this.qt, this.v3b.setScalar(t.sc));
        tw.add(this.mtx);
        this.anim.turbines.push({ slot: rot.add(this.mtx), t, ang: t.rot * 3 });
      }
      tw.flush(); rot.flush(); this.rotorPool = rot;
    }
    if (F.lighthouse) {
      const L = F.lighthouse, m = new THREE.Mesh(lighthouseGeo(), this.smat); m.position.set(L.x, L.h, L.z); m.castShadow = this.shadowOn; sc.add(m);
      if (env.night || env.weather === 'fog') {
        const beam = new THREE.Group(), cone = new THREE.Mesh(new THREE.ConeGeometry(22, 260, 20, 1, true), new THREE.MeshBasicMaterial({ color: '#FFF0C0', transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
        cone.rotation.z = Math.PI / 2; cone.position.x = -130; beam.add(cone); beam.position.set(L.x, L.h + 19.4, L.z); sc.add(beam); this.anim.beam = beam;
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), new THREE.MeshBasicMaterial({ color: '#FFF4D0', fog: false })); lamp.position.set(L.x, L.h + 19.4, L.z); sc.add(lamp);
      }
    }
    if (boats.length) {
      this.boatPools = { boat: new Pool([{ geo: propGeo('boat', B).body, mat: this.smat }], 40).addTo(sc), rowboat: new Pool([{ geo: propGeo('rowboat', B).body, mat: this.smat }], 40).addTo(sc) };
      for (const b of boats) {
        const pool = this.boatPools[b.small ? 'rowboat' : 'boat'];
        this.anim.boats.push({ b, pool, slot: pool.add(this.mtx.identity(), col(b.small ? '#FFFFFF' : ['#FFFFFF', '#E8F1FA', '#FFF4E4'][Math.floor(b.ph) % 3])) });
      }
    }
    // birds: two flocks circling ahead
    if (!env.night && env.weather !== 'rain' && env.weather !== 'fog') {
      const wg = propGeo('wing', B).body, bm = new THREE.MeshLambertMaterial({ color: F.gulls ? '#F4F6F8' : '#2C2A28', side: THREE.DoubleSide });
      this.birds = { L: new THREE.InstancedMesh(wg, bm, 18), Rw: new THREE.InstancedMesh(wg, bm, 18), flocks: [] };
      for (const m of [this.birds.L, this.birds.Rw]) { m.frustumCulled = false; sc.add(m); }
      for (let k = 0; k < 2; k++) this.birds.flocks.push({ s: 300 + k * 600, side: k ? 120 : -90, cx: 0, cz: 0, cy: 0 });
    }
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
      const span = 2 * (w + 1.4), cells = 16;
      for (let k = 0; k < cells; k++) {
        const u = -span / 2 + (k + 0.5) * span / cells;
        for (let row = 0; row < 2; row++) {
          const c = fin ? ((k + row) % 2 ? '#111' : '#F4F4F4') : row ? '#FF8A3D' : '#FF9F5E';
          parts.push(part(new THREE.BoxGeometry(span / cells, 0.5, 0.2), c, M(nL[0] * u, p.e + 4.7 + row * 0.5, nL[1] * u, 1, 1, 1, 0, Math.PI / 2 - p.h, 0)));
        }
      }
      const mesh = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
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
    const me = this.me;
    me.P = running ? (inp.power || 0) : 0;
    me.cad = running ? (inp.cadence != null ? inp.cadence : me.P > 0 ? 88 : 0) : 0;
    if (running) this.physics(me, me.P, dt, 1 - me.draft); else me.v = 0;
    // smoothed values: your speed, the gradient under you (bike-length average) and drafting
    const sm = this.sm || (this.sm = { v: 0, g: 0, d: 0 });
    const kS = (tau) => Math.min(1, dt / tau);
    sm.v += (me.v - sm.v) * kS(2);
    let ga = 0; for (let k = -5; k <= 10; k++) ga += pointAt(R, Math.max(0, Math.min(R.length, me.s + k * 2)), this.tmp2).g; ga /= 16;
    sm.g += (ga - sm.g) * kS(1.2);
    sm.d += (me.draft - sm.d) * kS(1.5);
    const mass = (cfg.weight || 75) + 9, crr = R.gravel ? 0.0075 : 0.004;
    const pace = (v, grade, cda) => { const th = Math.atan(grade / 100); return Math.max(0, ((crr * Math.cos(th) + Math.sin(th)) * mass * 9.81 * v + 0.5 * 1.2 * 0.32 * cda * v ** 3) / 0.976); };
    for (const g of this.ghosts) {
      const gap = g.s - me.s, A = cfg.adapt ?? 0.5;
      const f = 1 + 0.035 * Math.sin(this.t * 0.21 + g.ph) + 0.02 * Math.sin(this.t * 0.77 + g.ph * 2);
      const tgt = cfg.getTarget ? cfg.getTarget() : null;
      const base = (tgt != null ? tgt : ftp) * g.pct / 100 * f;
      let want = base;
      if (A > 0) {
        // ahead of you: ease off towards (a bit below) the power that holds your speed, so they wait;
        // behind you: push harder, up to +100% at full adapt
        const lo = 20 - 16 * A, hi = 60 - 45 * A, w = Math.min(1, A * 2);
        const pv = pace(sm.v, pointAt(R, g.s, this.tmp2).g * cfg.difficulty / 100, 1 - g.draft);
        if (gap > lo * 0.4) want = base + (Math.min(base, pv * 0.85) - base) * w * smooth(lo * 0.4, hi, gap);
        else if (gap < -lo * 0.4) want = base + (Math.min(base * (1 + A), Math.max(base, pv * 1.15)) - base) * w * smooth(lo * 0.4, hi, -gap);
      }
      g.Ps = g.Ps == null ? want : g.Ps + (want - g.Ps) * kS(2.5);
      g.P = running ? Math.max(0, g.Ps) : 0;
      g.cad = running ? 80 + Math.min(20, (g.P / ftp) * 14) : 0;
      if (running) this.physics(g, g.P, dt, 1 - g.draft); else g.v = 0;
      let target = g.baseLane;
      for (const o of order) { const gp = o.s - g.s; if (o !== g && gp > 0.5 && gp < 9) { target = o.lane; break; } }
      if (Math.abs(g.s - me.s) < 2.2 && Math.abs(g.lane - me.lane) < 0.8) target = me.lane + (g.lane > me.lane ? 1 : -1) * 1.0;
      g.laneT = target;
      g.lane += (g.laneT - g.lane) * Math.min(1, dt * 0.7);
    }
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
    const want = this.v3.set(pc.x + nx * lateral, Math.max(pc.e, p.e - back * 0.02) + upEff, pc.z + nz * lateral);
    const pa = pointAt(R, me.s + (side ? 0 : 9), {});
    const look = this.v3b.set(pa.x - Math.sin(pa.h) * me.lane, pa.e + (side ? 1 : 1.2), pa.z + Math.cos(pa.h) * me.lane);
    if (!this.camInit) { this.camPos.copy(want); this.camLook.copy(look); this.camInit = true; }
    const k = 1 - Math.exp(-dt * 5);
    this.camPos.lerp(want, k); this.camLook.lerp(look, k);
    const ground = terrainAt(R, this.camPos.x, this.camPos.z, {});
    if (!p.tunnel && this.camPos.y < ground + 1.2) this.camPos.y = ground + 1.2;
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
    for (const g of this.ghosts) g.model.label.visible = g.model.group.position.distanceTo(this.camPos) > 10;
    this.sky.position.copy(this.camPos);
    if (this.stars) this.stars.position.copy(this.camPos);
    this.sunDisc.position.copy(this.camPos).addScaledVector(this.sunDir, 7000); this.sunDisc.lookAt(this.camPos);
    this.sunGlow.position.copy(this.camPos).addScaledVector(this.sunDir, 7100); this.sunGlow.lookAt(this.camPos);
    if (this.water) { this.water.position.x = this.camPos.x; this.water.position.z = this.camPos.z; }
    this.focus = { x: p.x, z: p.z };
  }

  // ---------- moving things ----------
  animate(dt) {
    const t = this.t, A = this.anim, m = this.mtx, q = this.qt, e = this.eu, cam = this.camPos, R = this.R;
    // clouds drift and wrap around the camera
    const wx = 7 * this.env.wind, wz = 3 * this.env.wind;
    for (const c of this.clouds) {
      const x = c.bx + wx * t - cam.x, z = c.bz + wz * t - cam.z, S = 13000;
      c.m.position.set(cam.x + ((x % S) + S * 1.5) % S - S / 2, c.y, cam.z + ((z % S) + S * 1.5) % S - S / 2);
    }
    for (const tb of A.turbines) {
      tb.ang += dt * 1.1;
      const T = tb.t, off = 5.9 * T.sc;
      q.setFromEuler(e.set(0, T.rot, tb.ang, 'YXZ'));
      m.compose(this.v3.set(T.x + Math.sin(T.rot) * off, T.h - 2 + 72.5 * T.sc, T.z + Math.cos(T.rot) * off), q, this.v3b.setScalar(T.sc));
      this.rotorPool.set(tb.slot, m);
    }
    if (this.rotorPool) this.rotorPool.flush();
    for (const bt of A.boats) {
      const b = bt.b;
      q.setFromEuler(e.set(Math.sin(t * 0.9 + b.ph) * 0.04, b.rot + Math.sin(t * 0.05 + b.ph) * 0.2, Math.sin(t * 1.1 + b.ph) * 0.06));
      m.compose(this.v3.set(b.x, b.level - 0.1 + Math.sin(t * 1.3 + b.ph) * 0.15, b.z), q, this.v3b.setScalar(b.small ? 1 : 1.3));
      bt.pool.set(bt.slot, m);
    }
    if (this.boatPools) for (const p of Object.values(this.boatPools)) p.flush();
    if (A.beam) A.beam.rotation.y = t * 0.7;
    // spectators near you jump and cheer
    const mi = this.me.s / R.ds;
    let moved = false;
    for (const specs of A.specs.values()) for (const sp of specs) {
      const d = (sp.i - mi) * R.ds;
      if (d < -40 || d > 80) continue;
      const hop = d < 30 && d > -15 ? Math.abs(Math.sin(t * 7 + sp.ph)) * 0.32 : Math.abs(Math.sin(t * 3 + sp.ph)) * 0.05;
      q.setFromEuler(e.set(0, sp.yaw + Math.sin(t * 2 + sp.ph) * 0.15, 0));
      m.compose(this.v3.set(sp.x, sp.y + hop, sp.z), q, this.v3b.setScalar(sp.sc));
      this.specPool.set(sp.sl, m); moved = true;
    }
    if (moved) this.specPool.flush();
    // birds
    if (this.birds) {
      const B2 = this.birds; let k = 0;
      for (const f of B2.flocks) {
        if (!f.cy || f.s < this.me.s - 300) {
          f.s = this.me.s + 400 + Math.random() * 500;
          const p = pointAt(R, Math.min(R.length - 1, f.s), {});
          f.cx = p.x - Math.sin(p.h) * f.side; f.cz = p.z + Math.cos(p.h) * f.side;
          f.cy = Math.max(p.e, terrainAt(R, f.cx, f.cz)) + 45 + Math.random() * 40;
        }
        for (let j = 0; j < 9; j++, k++) {
          const a = t * 0.22 + j * 0.69, r = 22 + j * 4.5, x = f.cx + Math.cos(a) * r, z = f.cz + Math.sin(a) * r, y = f.cy + Math.sin(t * 0.5 + j) * 5;
          const yaw = -a, flap = Math.sin(t * 9 + j * 1.3) * 0.55;
          for (const [mesh, sg] of [[B2.L, 1], [B2.Rw, -1]]) {
            q.setFromEuler(e.set(0, yaw, flap * sg, 'YXZ'));
            m.compose(this.v3.set(x, y, z), q, this.v3b.set(1.4 * sg, 1.4, 1.4));
            mesh.setMatrixAt(k, m);
          }
        }
      }
      B2.L.instanceMatrix.needsUpdate = B2.Rw.instanceMatrix.needsUpdate = true;
    }
    // rain and snow
    if (this.rain) {
      const r = this.rain, o = r.off, p = r.pos, vx = 1.5 * this.env.wind;
      for (let k = 0; k < r.n; k++) {
        let y = o[k * 3 + 1] - 24 * dt; o[k * 3] += vx * dt * 0.1;
        if (y < -12) { y += 40; o[k * 3] = (Math.random() - 0.5) * 70; o[k * 3 + 2] = (Math.random() - 0.5) * 70; }
        o[k * 3 + 1] = y;
        const x = cam.x + o[k * 3], z = cam.z + o[k * 3 + 2], yy = cam.y + y;
        p[k * 6] = x; p[k * 6 + 1] = yy; p[k * 6 + 2] = z; p[k * 6 + 3] = x - vx * 0.03; p[k * 6 + 4] = yy + 0.75; p[k * 6 + 5] = z;
      }
      r.mesh.geometry.attributes.position.needsUpdate = true;
    }
    if (this.snow) {
      const s = this.snow, o = s.off, p = s.pos;
      for (let k = 0; k < s.n; k++) {
        let y = o[k * 3 + 1] - 1.3 * dt;
        if (y < -10) { y += 40; o[k * 3] = (Math.random() - 0.5) * 80; o[k * 3 + 2] = (Math.random() - 0.5) * 80; if (Math.abs(o[k * 3]) < 2.5 && Math.abs(o[k * 3 + 2]) < 2.5) o[k * 3] += 5; }
        o[k * 3 + 1] = y;
        p[k * 3] = cam.x + o[k * 3] + Math.sin(t * 0.8 + k) * 0.6; p[k * 3 + 1] = cam.y + y; p[k * 3 + 2] = cam.z + o[k * 3 + 2] + Math.cos(t * 0.6 + k * 1.3) * 0.6;
      }
      s.mesh.geometry.attributes.position.needsUpdate = true;
    }
    if (this.grass && this.grass.mesh.visible) this.grass.update(this.focus.x + Math.cos(pointAt(R, this.me.s, this.tmp).h) * 15, this.focus.z + Math.sin(this.tmp.h) * 15, 900);
  }

  frame(dt) {
    dt = Math.min(0.1, dt);
    this.frameNo++;
    this.U.uTime.value += dt;
    this.step(dt);
    this.updateCamera(dt);
    this.updateTiles(false);
    this.updateRoads();
    this.animate(dt);
    if (this.shadowOn && this.sun.castShadow) {
      const f = this.focus, sn = 2 * (this.q.shadowR || 80) / this.q.shadow;
      const fx = Math.round(f.x / sn) * sn, fz = Math.round(f.z / sn) * sn, fy = pointAt(this.R, this.me.s, this.tmp).e;
      this.sun.target.position.set(fx, fy, fz); this.sun.position.set(fx + this.sunDir.x * 300, fy + this.sunDir.y * 300, fz + this.sunDir.z * 300);
      this.sun.target.updateMatrixWorld();
      if (this.frameNo % 2 === 0) this.renderer.shadowMap.needsUpdate = true;
      this.sunSnap = 2 * (this.q.shadowR || 80) / this.q.shadow;
    }
    if (this.composer && this.bloomOn) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }

  async setupBloom() {
    try {
      const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
        import('./vendor/post/postprocessing/EffectComposer.js'), import('./vendor/post/postprocessing/RenderPass.js'),
        import('./vendor/post/postprocessing/UnrealBloomPass.js'), import('./vendor/post/postprocessing/OutputPass.js')]);
      if (this.disposed) return;
      const c = new EffectComposer(this.renderer);
      c.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), this.env.night ? 0.55 : 0.32, 0.45, this.env.night ? 0.7 : 0.88);
      c.addPass(this.bloom); c.addPass(new OutputPass());
      this.composer = c; this.bloomOn = true; this.resize();
    } catch (e) { console.warn('bloom off', e); }
  }

  start() {
    let last = performance.now(), lastDraw = 0;
    this.renderer.setAnimationLoop(() => {
      const now = performance.now();
      if (now - lastDraw < 15.5) return;     // max ~60 fps also on 90/120 Hz screens
      lastDraw = now;
      this.frame((now - last) / 1000); last = now;
      this.adapt(now);
    });
  }

  // keep at least ~30 fps: lower resolution first, then shadows, grass, far trees, view distance
  adapt(now) {
    const p = this.perf; p.n++;
    if (now - p.t0 < 1000) return;
    p.fps = p.n * 1000 / (now - p.t0); p.n = 0; p.t0 = now;
    if (this.cfg.autoQuality === false) return;
    if (p.cool > 0) { p.cool--; return; }
    if (p.fps < 31 && p.level < 5) { this.setLevel(p.level + 1); p.cool = 2; p.good = 0; }
    else if (p.fps > 55 && p.level > 0) { if (++p.good >= 5) { this.setLevel(p.level - 1); p.good = 0; p.cool = 3; } }
    else p.good = 0;
  }
  setLevel(l) {
    this.perf.level = l;
    const prs = [1, 0.85, 0.72, 0.64, 0.56, 0.5];
    this.renderer.setPixelRatio(Math.max(0.5, this.basePR * prs[l])); this.resize();
    if (this.shadowOn) this.sun.castShadow = l < 2;
    this.bloomOn = l < 1;
    if (this.grass) this.grass.visible = l < 3;
    for (const pl of Object.values(this.farPools)) pl.visible = l < 4;
    this.scene.fog.far = this.fogFar * (l >= 5 ? 0.7 : 1);
  }

  resize() {
    const el = this.renderer.domElement.parentElement;
    const w = el.clientWidth || 800, h = el.clientHeight || 500;
    this.renderer.setSize(w, h, false);
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); }
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  cycleView() { this.view = (this.view + 1) % 4; }

  state() {
    const p = pointAt(this.R, this.me.s, {});
    return {
      s: this.me.s, v: this.me.v, grade: p.g, gradeEff: p.g * this.cfg.difficulty / 100, draft: this.me.draft, tunnel: p.tunnel, elev: p.e, h: p.h,
      gradeSm: (this.sm ? this.sm.g : p.g) * this.cfg.difficulty / 100, draftSm: this.sm ? this.sm.d : 0, crr: this.R.gravel ? 0.0075 : 0.004,
      fps: this.perf.fps, level: this.perf.level,
      riders: this.riders.map(r => ({ name: r.name, color: r.color, s: r.s, P: r.P, me: r === this.me, draft: r.draft, pct: r.pct })),
    };
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    if (this.composer) this.composer.dispose();
    this.ro.disconnect();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach(m => { if (m.map && !m.map.isCanvasTexture) m.map.dispose(); m.dispose(); }); });
    this.detail.dispose();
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

