// Route generator, biomes and terrain for World mode.
// Pure JS (no three.js) so it can be tested in node.

// ---------- seeded random + noise ----------
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeNoise(seed) {
  const r = mulberry32(seed);
  const p = new Uint16Array(512), g = new Float32Array(256);
  for (let i = 0; i < 256; i++) { p[i] = i; g[i] = r() * 2 - 1; }
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const n2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const X = xi & 255, Y = yi & 255;
    const a = g[p[p[X] + Y]], b = g[p[p[X + 1] + Y]], c = g[p[p[X] + Y + 1]], d = g[p[p[X + 1] + Y + 1]];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  n2.fbm = (x, y, oct = 4) => {
    let s = 0, a = 1, f = 1, t = 0;
    for (let i = 0; i < oct; i++) { s += a * n2(x * f + i * 17.3, y * f - i * 9.1); t += a; a *= 0.5; f *= 2.03; }
    return s / t;
  };
  n2.ridged = (x, y, oct = 4) => {
    let s = 0, a = 1, f = 1, t = 0;
    for (let i = 0; i < oct; i++) { s += a * (1 - Math.abs(n2(x * f + i * 31.7, y * f + i * 7.7))); t += a; a *= 0.5; f *= 2.1; }
    return s / t;
  };
  return n2;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hex = h => { const n = parseInt(h.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

// ---------- biomes ----------
// side(ctx): terrain height relative to the road at lateral offset d (negative side = valley/water side)
// ground(ctx): vertex colour. scenery: what grows where (density per m² at full forest mask).
export const BIOMES = {
  spruce: {
    name: 'Spruce forest', chip: '#2F6B3A', sky: ['#4A7FC0', '#CFE0EE'], fog: '#BFD2E0', far: 2600, sun: [0.5, 0.8, 0.3],
    hills: 40, slopeL: 0.16, slopeR: 0.10, mtn: 420, base: 650, road: 'asphalt',
    grass: '#3E6E35', grass2: '#4D7F3A', rock: '#6E7072', forestTint: 0.55,
    scenery: [['spruce', 0.0045], ['rock', 0.0003]], forest: 0.25,
  },
  leaf: {
    name: 'Leaf forest', chip: '#5E9E3E', sky: ['#5B8FD0', '#DCE9F2'], fog: '#C9DCE6', far: 2400, sun: [0.4, 0.85, 0.4],
    hills: 28, slopeL: 0.08, slopeR: 0.08, mtn: 180, base: 320, road: 'asphalt',
    grass: '#5C9442', grass2: '#6FA64A', rock: '#7B7B74', forestTint: 0.6,
    scenery: [['round', 0.004], ['bush', 0.0012]], forest: 0.1,
  },
  autumn: {
    name: 'Autumn forest', chip: '#D2691E', sky: ['#6E93C4', '#F1E2C8'], fog: '#E3D6C2', far: 2300, sun: [0.6, 0.55, 0.4],
    hills: 30, slopeL: 0.1, slopeR: 0.07, mtn: 220, base: 380, road: 'asphalt',
    grass: '#8C8A3E', grass2: '#A4893F', rock: '#7D746A', forestTint: 0.5,
    scenery: [['autumnA', 0.0016], ['autumnB', 0.0014], ['autumnC', 0.0012], ['spruce', 0.0004]], forest: 0.1,
  },
  desert: {
    name: 'Desert', chip: '#D9A75B', sky: ['#6FA3D6', '#F3E2C4'], fog: '#EBD8B8', far: 3600, sun: [0.3, 0.7, -0.5],
    hills: 10, dunes: 18, mesas: 140, slopeL: 0.02, slopeR: 0.02, mtn: 0, base: 520, road: 'asphalt', roadTone: 0.85,
    grass: '#D9B37A', grass2: '#E6C58C', rock: '#B06A3E', forestTint: 0,
    scenery: [['cactus', 0.0006], ['rock', 0.0005], ['deadbush', 0.0006]], forest: -1,
  },
  canyon: {
    name: 'Red canyon', chip: '#B4532A', sky: ['#4F86C6', '#F0D8B6'], fog: '#E2C4A0', far: 3000, sun: [0.7, 0.6, 0.2],
    hills: 6, canyon: 75, slopeL: 0, slopeR: 0, mtn: 0, base: 900, road: 'asphalt', roadTone: 0.9,
    grass: '#C98A56', grass2: '#D49A62', rock: '#A9532E', forestTint: 0,
    scenery: [['rock', 0.0008], ['deadbush', 0.0007], ['juniper', 0.0005]], forest: -1,
  },
  alpine: {
    name: 'Alpine pass', chip: '#7E8C9A', sky: ['#3C78C8', '#D6E5F2'], fog: '#C9D8E6', far: 3400, sun: [0.5, 0.75, 0.35],
    hills: 45, slopeL: 0.32, slopeR: 0.26, mtn: 950, base: 1100, road: 'asphalt', rail: true, poles: true,
    grass: '#5C8A45', grass2: '#7A9A52', rock: '#7A7D80', snow: true, forestTint: 0.45,
    scenery: [['spruce', 0.003], ['rock', 0.0008]], forest: 0.15, treeline: 1900,
  },
  coast: {
    name: 'Sea cliffs', chip: '#2E86C1', sky: ['#3F86D0', '#D8EAF5'], fog: '#CFE1EE', far: 3200, sun: [0.4, 0.8, 0.4],
    hills: 30, slopeL: 0.2, slopeR: 0.1, mtn: 300, base: 60, road: 'asphalt', rail: true,
    water: { side: -1, drop: 0.55, depth: 22, color: '#2C7FB8' },
    grass: '#6B9447', grass2: '#829E52', rock: '#8B8577', sand: '#D9C79A', forestTint: 0.35,
    scenery: [['umbrella', 0.0012], ['bush', 0.0012], ['rock', 0.0004]], forest: 0.0,
  },
  gravel: {
    name: 'Gravel backroads', chip: '#9C7A4C', sky: ['#5A8BC9', '#E2EBF0'], fog: '#D3DFE4', far: 2400, sun: [0.45, 0.8, 0.3],
    hills: 26, slopeL: 0.06, slopeR: 0.05, mtn: 150, base: 420, road: 'gravel',
    grass: '#6E9A48', grass2: '#8DAA55', rock: '#86806F', forestTint: 0.5,
    scenery: [['round', 0.0016], ['spruce', 0.0012], ['bush', 0.0015], ['hay', 0.0002]], forest: 0.15,
  },
  farmland: {
    name: 'Farmland', chip: '#C9B04A', sky: ['#5F95D6', '#E5EEF4'], fog: '#D6E2EA', far: 3000, sun: [0.5, 0.8, 0.3],
    hills: 7, slopeL: 0.01, slopeR: 0.01, mtn: 120, base: 180, road: 'asphalt', fields: true,
    grass: '#7DA84E', grass2: '#A9B95A', rock: '#8B8676', forestTint: 0.4,
    scenery: [['poplar', 0.0006], ['house', 0.00008], ['hay', 0.0004], ['round', 0.0004]], forest: 0.45,
  },
  winter: {
    name: 'Winter forest', chip: '#C7D6E6', sky: ['#8FA6BF', '#E6ECF1'], fog: '#DCE4EB', far: 2000, sun: [0.3, 0.6, 0.6],
    hills: 32, slopeL: 0.12, slopeR: 0.08, mtn: 450, base: 900, road: 'asphalt', poles: true, snowAll: true, roadTone: 1.05,
    grass: '#EEF3F8', grass2: '#DFE7EF', rock: '#8E959C', forestTint: 0.25,
    scenery: [['snowspruce', 0.0035], ['rock', 0.0002]], forest: 0.2,
  },
  volcanic: {
    name: 'Volcanic fields', chip: '#3A3330', sky: ['#43507A', '#F0A77A'], fog: '#C9967E', far: 2800, sun: [-0.6, 0.35, 0.5], sunColor: '#FFC48A',
    hills: 36, ridgedHills: true, slopeL: 0.12, slopeR: 0.08, mtn: 0, volcano: 1100, base: 700, road: 'asphalt',
    grass: '#3B3532', grass2: '#4A403A', rock: '#2B2624', lava: true, forestTint: 0,
    scenery: [['rock', 0.0009], ['deadtree', 0.0003]], forest: -1,
  },
  tropical: {
    name: 'Tropical lagoon', chip: '#18B4A8', sky: ['#2E8FE0', '#DFF3F7'], fog: '#CFEBF0', far: 3000, sun: [0.3, 0.9, 0.3],
    hills: 22, slopeL: 0.14, slopeR: 0.05, mtn: 260, base: 14, road: 'asphalt',
    water: { side: -1, drop: 0.18, depth: 8, color: '#1FB5B0' },
    grass: '#4E9A3C', grass2: '#62AE45', rock: '#7F7A68', sand: '#EEDDB0', forestTint: 0.4,
    scenery: [['palm', 0.0016], ['bush', 0.0014]], forest: -0.1,
  },
  savanna: {
    name: 'Savanna', chip: '#C9A44A', sky: ['#4F8CD0', '#F2E6C8'], fog: '#E6DABE', far: 3600, sun: [0.4, 0.8, 0.3],
    hills: 9, slopeL: 0.02, slopeR: 0.02, mtn: 0, mesas: 60, base: 1300, road: 'gravel',
    grass: '#C2A653', grass2: '#B89A48', rock: '#8E6E4E', forestTint: 0.15,
    scenery: [['acacia', 0.0005], ['bush', 0.0005], ['rock', 0.0002]], forest: -0.2,
  },
  mediterranean: {
    name: 'Mediterranean hills', chip: '#9AA45A', sky: ['#3E86D4', '#EAF1F4'], fog: '#DDE8EE', far: 3400, sun: [0.4, 0.8, 0.4],
    hills: 36, slopeL: 0.14, slopeR: 0.05, mtn: 260, base: 120, road: 'asphalt', rail: true,
    water: { side: -1, drop: 0.16, depth: 30, color: '#2A78B5' },
    grass: '#94A057', grass2: '#A9A765', rock: '#B5A98F', sand: '#DCCB9E', forestTint: 0.35,
    scenery: [['olive', 0.0018], ['cypress', 0.0008], ['house', 0.00006]], forest: 0.0,
  },
  lakeside: {
    name: 'Lakeside', chip: '#3D8BC2', sky: ['#4C88CC', '#DCE9F2'], fog: '#CADBE7', far: 3000, sun: [0.45, 0.8, 0.35],
    hills: 34, slopeL: 0.2, slopeR: 0.1, mtn: 650, base: 420, road: 'asphalt', rail: true,
    water: { side: -1, drop: 0.4, depth: 18, color: '#2F6FA6' },
    grass: '#4E8A3E', grass2: '#5F9946', rock: '#7A7C7C', sand: '#C9BE96', snow: true, forestTint: 0.5,
    scenery: [['spruce', 0.0025], ['round', 0.001]], forest: 0.1,
  },
};
for (const [id, b] of Object.entries(BIOMES)) {
  b.id = id;
  for (const k of ['grass', 'grass2', 'rock', 'sand']) if (b[k]) b['_' + k] = hex(b[k]);
}

// ---------- preset routes ----------
// profile: flat | rolling | hilly | climb | pass | mountain
export const PRESETS = [
  { name: 'Spruce Valley Loop', biome: 'spruce', seed: 11, km: 18, profile: 'rolling' },
  { name: 'Hochwald Climb', biome: 'spruce', seed: 23, km: 12, profile: 'climb', switchbacks: true },
  { name: 'Beech Lane', biome: 'leaf', seed: 31, km: 15, profile: 'rolling' },
  { name: 'Oakwood Hills', biome: 'leaf', seed: 47, km: 24, profile: 'hilly' },
  { name: 'Golden October', biome: 'autumn', seed: 53, km: 20, profile: 'rolling' },
  { name: 'Maple Ridge', biome: 'autumn', seed: 59, km: 16, profile: 'hilly' },
  { name: 'Dune Highway', biome: 'desert', seed: 61, km: 30, profile: 'flat' },
  { name: 'Mesa Rollers', biome: 'desert', seed: 67, km: 22, profile: 'rolling' },
  { name: 'Red Canyon Run', biome: 'canyon', seed: 71, km: 25, profile: 'rolling', tunnels: 2 },
  { name: 'Col des Nuages', biome: 'alpine', seed: 79, km: 22, profile: 'pass', switchbacks: true, tunnels: 1 },
  { name: 'Glacier Road', biome: 'alpine', seed: 83, km: 14, profile: 'climb', switchbacks: true },
  { name: 'Tunnel Gorge', biome: 'alpine', seed: 89, km: 18, profile: 'mountain', tunnels: 4 },
  { name: 'Cliffside Corniche', biome: 'coast', seed: 97, km: 26, profile: 'hilly', tunnels: 2 },
  { name: 'Lighthouse Sprint', biome: 'coast', seed: 101, km: 10, profile: 'rolling' },
  { name: 'Dusty Gravel 40', biome: 'gravel', seed: 103, km: 40, profile: 'hilly' },
  { name: 'Forest Gravel Climb', biome: 'gravel', seed: 107, km: 11, profile: 'climb' },
  { name: 'Harvest Flats', biome: 'farmland', seed: 109, km: 30, profile: 'flat' },
  { name: 'Frozen Pines', biome: 'winter', seed: 113, km: 16, profile: 'rolling' },
  { name: 'Ash & Fire', biome: 'volcanic', seed: 127, km: 20, profile: 'climb', switchbacks: true },
  { name: 'Lagoon Loop', biome: 'tropical', seed: 131, km: 18, profile: 'flat' },
  { name: 'Acacia Plains', biome: 'savanna', seed: 137, km: 28, profile: 'rolling' },
  { name: 'Olive Coast', biome: 'mediterranean', seed: 139, km: 24, profile: 'hilly', tunnels: 1 },
  { name: 'Lakeshore Drive', biome: 'lakeside', seed: 149, km: 20, profile: 'rolling', tunnels: 1 },
  { name: 'Alpine Lake Climb', biome: 'lakeside', seed: 151, km: 13, profile: 'climb', switchbacks: true },
];

// ---------- profile ----------
function profileGrades(type, L, r, maxG) {
  const n = Math.ceil(L / 10) + 1, g = new Float32Array(n);
  const ph = [r() * 6.28, r() * 6.28, r() * 6.28];
  let seg = 0, segG = 0, segEnd = 0, sign = r() < 0.5 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const s = i * 10, f = s / L;
    let v = 0;
    switch (type) {
      case 'flat': v = 0.8 * Math.sin(s / 900 + ph[0]) + 0.4 * Math.sin(s / 310 + ph[1]); break;
      case 'rolling': v = 3.2 * Math.sin(s / 520 + ph[0]) + 1.4 * Math.sin(s / 190 + ph[1]); break;
      case 'hilly':
        if (s >= segEnd) { seg = 400 + r() * 1200; segEnd = s + seg; sign = -sign; segG = sign * (2 + r() * 6); }
        v = segG + 0.8 * Math.sin(s / 120 + ph[2]); break;
      case 'climb':
        if (f < 0.06) v = 0.8;
        else if (f > 0.96) v = 1;
        else { if (s >= segEnd) { segEnd = s + 200 + r() * 500; segG = 5 + r() * 4; } v = segG; }
        break;
      case 'pass':
        if (f < 0.05) v = 1;
        else if (f < 0.5) { if (s >= segEnd) { segEnd = s + 200 + r() * 500; segG = 5.5 + r() * 3.5; } v = segG; }
        else if (f < 0.53) v = 0.5;
        else if (f < 0.97) { if (s >= segEnd) { segEnd = s + 200 + r() * 500; segG = -(5 + r() * 3.5); } v = segG; }
        else v = 0;
        break;
      case 'mountain':
        if (s >= segEnd) { seg = 1500 + r() * 3000; segEnd = s + seg; sign = -sign; segG = sign * (3 + r() * 4); }
        v = segG + Math.sin(s / 150 + ph[1]); break;
    }
    g[i] = v;
  }
  // smooth (moving average 250 m) and clamp
  const out = new Float32Array(n), w = 12;
  for (let i = 0; i < n; i++) {
    let a = 0, c = 0;
    for (let k = -w; k <= w; k++) { const j = i + k; if (j >= 0 && j < n) { a += g[j]; c++; } }
    out[i] = clamp(a / c, -maxG, maxG);
  }
  return out;
}

function selfClear(X, Z, SW, N) {
  // smallest distance between two parts of the route that are >600 m apart along it (switchbacks excluded)
  const C = 80, grid = new Map();
  let minD = 1e9;
  for (let j = 0; j < N; j += 10) {
    const cx = Math.floor(X[j] / C), cz = Math.floor(Z[j] / C);
    if (!SW[j]) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const arr = grid.get((cx + a) * 100003 + cz + b); if (!arr) continue;
      for (const k of arr) { if (j - k < 300 || SW[k]) continue; const d = Math.hypot(X[j] - X[k], Z[j] - Z[k]); if (d < minD) minD = d; }
    }
    const key = cx * 100003 + cz; let arr = grid.get(key); if (!arr) grid.set(key, arr = []); arr.push(j);
  }
  return minD;
}

// ---------- route builder ----------
export function buildRoute(def) {
  if (def.gpx) return buildGpxRoute(def);
  const B = BIOMES[def.biome] || BIOMES.spruce;
  const r = mulberry32((def.seed * 7919 + 13) | 0);
  const L = Math.max(2000, def.km * 1000), ds = 2, N = Math.floor(L / ds) + 1;
  const gravel = def.gravel || B.road === 'gravel';
  const grades = profileGrades(def.profile || 'rolling', L, r, gravel ? 13 : 11);
  const gradeAt = s => grades[Math.min(grades.length - 1, Math.round(s / 10))];

  // switchback zones: steep stretches
  const zones = [];
  if (def.switchbacks) {
    let run = 0, start = 0;
    for (let s = 0; s < L; s += 10) {
      if (gradeAt(s) > 5.5) { if (!run) start = s; run += 10; } else run = 0;
      if (run >= 1400 && zones.length < 2 && (!zones.length || start > zones[zones.length - 1].end + 1500)) {
        const legs = 4 + Math.floor(r() * 4), leg = 150 + r() * 110, R = 13;
        const len = 100 + legs * (leg + Math.PI * R) + 100;
        if (start + 200 + len < L - 300) { zones.push({ start: start + 200, end: start + 200 + len, legs, leg, R }); run = 0; s = start + 200 + len; }
      }
    }
  }

  const E = new Float32Array(N), T = new Uint8Array(N);
  let X, Z, H, SW;
  for (let variant = 0; variant < 25; variant++) {
  X = new Float64Array(N); Z = new Float64Array(N); H = new Float32Array(N); SW = new Uint8Array(N);
  const curv = makeNoise(def.seed + 5 + variant * 101);
  const kmax = (def.profile === 'flat' ? 0.0026 : 0.0042) * (1 - Math.min(0.5, variant * 0.03));
  let x = 0, z = 0, h = (def.seed * 0.618 + variant * 1.3) % (Math.PI * 2);
  // spatial hash for self-avoidance
  const avoid = new Map(), AC = 60;
  const akey = (ix, iz) => ix * 100003 + iz;
  let zi = 0, zState = null;
  for (let i = 0; i < N; i++) {
    const s = i * ds;
    X[i] = x; Z[i] = z; H[i] = h;
    let k = kmax * curv.fbm(s / 650, 0.5, 3) * 1.6;
    // switchback state machine
    const zn = zones[zi];
    if (zn && s >= zn.start && s < zn.end) {
      SW[i] = 1;
      if (!zState) zState = { base: h, phase: 0, t: 0, dir: r() < 0.5 ? 1 : -1, leg: 0 };
      const st = zState, u = s - zn.start;
      // plan: 50 m turn in (+80deg), then legs with hairpins, then turn out
      const inLen = 60, hp = Math.PI * zn.R;
      if (u < inLen) k = st.dir * (80 * Math.PI / 180) / inLen;
      else {
        const v = u - inLen, per = zn.leg + hp, li = Math.floor(v / per), w = v - li * per;
        if (li < zn.legs) k = w < zn.leg ? 0 : (li % 2 ? 1 : -1) * st.dir * Math.PI / hp;
        else {
          const outU = v - zn.legs * per;
          const legsDir = zn.legs % 2 ? -1 : 1;
          k = outU < inLen ? -legsDir * st.dir * (80 * Math.PI / 180) / inLen : 0;
        }
      }
    } else {
      if (zState && zn && s >= zn.end) { zState = null; zi++; }
      // steer away from earlier route: look ahead at two distances
      for (const [la, rad, pw] of [[70, 150, 0.016], [160, 190, 0.009]]) {
        const lx = x + Math.cos(h) * la, lz = z + Math.sin(h) * la;
        const cx = Math.floor(lx / AC), cz = Math.floor(lz / AC);
        let near = null, nd = rad * rad;
        for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
          const arr = avoid.get(akey(cx + a, cz + b)); if (!arr) continue;
          for (const j of arr) { if (i - j < 300) continue; const dd = (X[j] - lx) ** 2 + (Z[j] - lz) ** 2; if (dd < nd) { nd = dd; near = j; } }
        }
        if (near !== null) {
          const cross = Math.cos(h) * (Z[near] - z) - Math.sin(h) * (X[near] - x);
          k += (cross > 0 ? -1 : 1) * pw * (1.4 - Math.sqrt(nd) / rad);
        }
      }
      k = clamp(k, -0.03, 0.03);
    }
    if (i % 5 === 0) {
      const kk = akey(Math.floor(x / AC), Math.floor(z / AC));
      let arr = avoid.get(kk); if (!arr) avoid.set(kk, arr = []); arr.push(i);
    }
    h += k * ds;
    x += Math.cos(h) * ds; z += Math.sin(h) * ds;
  }
  if (selfClear(X, Z, SW, N) >= 70) break;
  }

  // elevation
  let e = B.base;
  for (let i = 0; i < N; i++) { E[i] = e; e += gradeAt(i * ds) / 100 * ds; }
  let minE = Infinity, maxE = -Infinity;
  for (let i = 0; i < N; i++) { minE = Math.min(minE, E[i]); maxE = Math.max(maxE, E[i]); }
  let water = null;
  if (B.water) {
    // keep the road at least ~12 m above the water
    const lift = Math.max(0, B.base - minE);
    for (let i = 0; i < N; i++) E[i] += lift;
    minE += lift; maxE += lift;
    water = { level: minE - (B.water.depth || 20), color: B.water.color, side: B.water.side, drop: B.water.drop };
  }

  // tunnels
  const tunnels = [];
  const want = def.tunnels || 0;
  for (let tries = 0; tunnels.length < want && tries < 200; tries++) {
    const len = 250 + r() * 450, s0 = 1200 + r() * (L - 3000);
    const i0 = Math.floor(s0 / ds), i1 = Math.floor((s0 + len) / ds);
    if (i1 >= N - 50) continue;
    let ok = true;
    for (let i = i0 - 400; i <= i1 + 400 && ok; i++) if (i >= 0 && i < N && (SW[i] || T[i])) ok = false;
    if (!ok) continue;
    tunnels.push([i0, i1]);
    for (let i = i0; i <= i1; i++) T[i] = 1;
  }
  tunnels.sort((a, b) => a[0] - b[0]);

  // smoothed gradient (%)
  const G = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 5), b = Math.min(N - 1, i + 5);
    G[i] = (E[b] - E[a]) / ((b - a) * ds) * 100;
  }
  let gain = 0;
  for (let i = 1; i < N; i++) if (E[i] > E[i - 1]) gain += E[i] - E[i - 1];

  const route = {
    def, name: def.name || 'Random route', biome: B, gravel, N, ds, length: (N - 1) * ds,
    X, Z, E, H, G, T, SW, tunnels, water, minE, maxE, gain,
    maxGrade: Math.max(...Array.from(G).map(Math.abs)),
    snowLine: B.snowAll ? -1e9 : B.snow ? maxE + 60 : 1e9,
    noise: makeNoise(def.seed * 3 + 1), noise2: makeNoise(def.seed * 5 + 2),
  };
  buildIndex(route);
  addFeatures(route);
  return route;
}

// ---------- GPX routes ----------
// def.gpx = flat [x, z, e, ...] in metres, ~10 m apart (made by gpxToDef)
function buildGpxRoute(def) {
  const B = BIOMES[def.biome] || BIOMES.spruce, P = def.gpx, n = P.length / 3;
  const cum = new Float64Array(n);
  for (let k = 1; k < n; k++) cum[k] = cum[k - 1] + Math.hypot(P[k * 3] - P[k * 3 - 3], P[k * 3 + 1] - P[k * 3 - 2]);
  const ds = 2, L = cum[n - 1], N = Math.max(2, Math.floor(L / ds) + 1);
  const X = new Float64Array(N), Z = new Float64Array(N), E = new Float32Array(N), H = new Float32Array(N);
  let k = 0;
  for (let i = 0; i < N; i++) {
    const s = i * ds;
    while (k < n - 2 && cum[k + 1] < s) k++;
    const t = clamp((s - cum[k]) / ((cum[k + 1] - cum[k]) || 1), 0, 1);
    X[i] = P[k * 3] + (P[k * 3 + 3] - P[k * 3]) * t;
    Z[i] = P[k * 3 + 1] + (P[k * 3 + 4] - P[k * 3 + 1]) * t;
    E[i] = P[k * 3 + 2] + (P[k * 3 + 5] - P[k * 3 + 2]) * t;
  }
  // smooth the line a little (GPS jitter) and the elevation more (barometer noise)
  const sm = (A, w) => { const o = new Float64Array(A.length); let acc = 0, c = 0; const m = A.length;
    for (let i = -w; i < m; i++) { if (i + w < m) { acc += A[i + w]; c++; } if (i - w - 1 >= 0) { acc -= A[i - w - 1]; c--; } if (i >= 0) o[i] = acc / c; } return o; };
  const Xs = sm(X, 4), Zs = sm(Z, 4), Es = sm(E, 20);
  for (let i = 0; i < N; i++) { X[i] = Xs[i]; Z[i] = Zs[i]; E[i] = Es[i]; }
  let prev = 0;
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 2), b = Math.min(N - 1, i + 2);
    let h = Math.atan2(Z[b] - Z[a], X[b] - X[a]);
    if (i) { while (h - prev > Math.PI) h -= 2 * Math.PI; while (h - prev < -Math.PI) h += 2 * Math.PI; }
    H[i] = prev = h;
  }
  let minE = Infinity, maxE = -Infinity;
  for (let i = 0; i < N; i++) { minE = Math.min(minE, E[i]); maxE = Math.max(maxE, E[i]); }
  const G = new Float32Array(N);
  for (let i = 0; i < N; i++) { const a = Math.max(0, i - 5), b = Math.min(N - 1, i + 5); G[i] = clamp((E[b] - E[a]) / ((b - a) * ds) * 100, -25, 25); }
  let gain = 0;
  for (let i = 1; i < N; i++) if (E[i] > E[i - 1]) gain += E[i] - E[i - 1];
  const water = B.water ? { level: minE - (B.water.depth || 20), color: B.water.color, side: B.water.side, drop: B.water.drop } : null;
  const route = {
    def, name: def.name || 'GPX route', biome: B, gravel: def.gravel || B.road === 'gravel', N, ds, length: (N - 1) * ds,
    X, Z, E, H, G, T: new Uint8Array(N), SW: new Uint8Array(N), tunnels: [], water, minE, maxE, gain,
    maxGrade: Math.max(...Array.from(G).map(Math.abs)),
    snowLine: B.snowAll ? -1e9 : B.snow ? Math.max(maxE + 60, 2300) : 1e9,
    noise: makeNoise(def.seed * 3 + 1), noise2: makeNoise(def.seed * 5 + 2), gpx: true,
  };
  buildIndex(route);
  addFeatures(route);
  return route;
}

// parse GPX text -> route definition (points every ~10 m, local metres, north up)
export function gpxToDef(text, opts = {}) {
  const pts = [];
  const re = /<(?:trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:trkpt|rtept)>)/g;
  let m;
  while ((m = re.exec(text))) {
    const lat = parseFloat((/lat\s*=\s*["']([^"']+)/.exec(m[1]) || [])[1]), lon = parseFloat((/lon\s*=\s*["']([^"']+)/.exec(m[1]) || [])[1]);
    const ele = m[2] ? parseFloat((/<ele>\s*([^<]+)<\/ele>/.exec(m[2]) || [])[1]) : NaN;
    if (isFinite(lat) && isFinite(lon)) pts.push([lat, lon, ele]);
  }
  if (pts.length < 2) throw new Error('No track points found in this GPX file');
  const lat0 = pts[0][0], lon0 = pts[0][1], kx = Math.cos(lat0 * Math.PI / 180) * 111320, kz = 110540;
  let lastE = 0;
  const xyz = pts.map(([la, lo, e]) => { if (isFinite(e)) lastE = e; return [(lo - lon0) * kx, -(la - lat0) * kz, isFinite(e) ? e : NaN]; });
  // fill missing elevation
  const firstE = (xyz.find(p => isFinite(p[2])) || [0, 0, 300])[2];
  let pe = firstE; for (const p of xyz) { if (!isFinite(p[2])) p[2] = pe; pe = p[2]; }
  const out = [xyz[0][0], xyz[0][1], xyz[0][2]];
  let acc = 0;
  for (let k = 1; k < xyz.length; k++) {
    const d = Math.hypot(xyz[k][0] - out[out.length - 3], xyz[k][1] - out[out.length - 2]);
    if (d >= 10 || k === xyz.length - 1) { if (d > 0.5) out.push(Math.round(xyz[k][0] * 10) / 10, Math.round(xyz[k][1] * 10) / 10, Math.round(xyz[k][2] * 10) / 10); }
  }
  let len = 0; for (let k = 3; k < out.length; k += 3) len += Math.hypot(out[k] - out[k - 3], out[k + 1] - out[k - 2]);
  if (len < 500) throw new Error('Track is shorter than 500 m');
  const name = (/<name>\s*(?:<!\[CDATA\[)?([^<\]]+)/.exec(text) || [])[1];
  let maxE = -Infinity; for (let k = 2; k < out.length; k += 3) maxE = Math.max(maxE, out[k]);
  let biome = opts.biome && opts.biome !== 'any' ? opts.biome : maxE > 1500 ? 'alpine' : maxE > 700 ? 'spruce' : 'leaf';
  let h = 7; for (let k = 0; k < out.length; k += 31) h = (h * 31 + Math.round(out[k] * 7)) | 0;
  return { name: (name || opts.name || 'GPX route').trim().slice(0, 60), biome, seed: Math.abs(h) % 1000000 || 1, km: Math.round(len / 100) / 10, profile: 'gpx', gpx: out };
}

// ---------- nearest-point index ----------
function buildIndex(R) {
  const C = 32, hash = new Map(), coarse = [];
  for (let i = 0; i < R.N; i += 2) {
    const k = Math.floor(R.X[i] / C) * 100003 + Math.floor(R.Z[i] / C);
    let a = hash.get(k); if (!a) hash.set(k, a = []); a.push(i);
    if (i % 24 === 0) coarse.push(i);
  }
  R._hash = hash; R._coarse = coarse; R._cc = new Map();
}

// fills out = {i, d, dist}; d = signed lateral offset (positive = left of travel direction)
export function nearest(R, x, z, out) {
  const C = 32, cx = Math.floor(x / C), cz = Math.floor(z / C);
  let best = -1, bd = Infinity;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const arr = R._hash.get((cx + a) * 100003 + cz + b); if (!arr) continue;
    for (let k = 0; k < arr.length; k++) {
      const j = arr[k], dx = R.X[j] - x, dz = R.Z[j] - z, dd = dx * dx + dz * dz;
      if (dd < bd) { bd = dd; best = j; }
    }
  }
  if (best < 0) {
    const key = Math.floor(x / 64) * 100003 + Math.floor(z / 64);
    let c = R._cc.get(key);
    if (c === undefined) {
      const qx = (Math.floor(x / 64) + 0.5) * 64, qz = (Math.floor(z / 64) + 0.5) * 64;
      let cd = Infinity;
      for (const j of R._coarse) { const dd = (R.X[j] - qx) ** 2 + (R.Z[j] - qz) ** 2; if (dd < cd) { cd = dd; c = j; } }
      R._cc.set(key, c);
    }
    best = c;
    for (let j = Math.max(0, c - 24); j <= Math.min(R.N - 1, c + 24); j += 2) {
      const dd = (R.X[j] - x) ** 2 + (R.Z[j] - z) ** 2; if (dd < bd) { bd = dd; best = j; }
    }
  }
  for (let j = Math.max(0, best - 2); j <= Math.min(R.N - 1, best + 2); j++) {
    const dd = (R.X[j] - x) ** 2 + (R.Z[j] - z) ** 2; if (dd < bd) { bd = dd; best = j; }
  }
  const h = R.H[best];
  out.i = best;
  out.d = (x - R.X[best]) * -Math.sin(h) + (z - R.Z[best]) * Math.cos(h);
  out.dist = Math.sqrt(bd);
  return out;
}

// ---------- terrain ----------
const NR = { i: 0, d: 0, dist: 0 };
// returns height; fills info {ad, rel, forest, water} for colouring/scenery
export function terrainAt(R, x, z, info) {
  const B = R.biome, n = R.noise, n2 = R.noise2;
  nearest(R, x, z, NR);
  const i = NR.i, d = NR.d, ad = Math.abs(d), er = R.E[i];
  const away = smooth(10, 70, ad);
  let side;
  if (B.canyon) {
    const wall = smooth(20, 34, ad + n(x / 40, z / 40) * 6);
    side = wall * (B.canyon + n.fbm(x / 300, z / 300) * 25) + n2.fbm(x / 80, z / 80) * 6 * away;
  } else {
    const hillN = B.ridgedHills ? (n.ridged(x / 260, z / 260, 4) - 0.55) * 1.8 : n.fbm(x / 240, z / 240, 4);
    side = hillN * B.hills * away + n2.fbm(x / 55, z / 55, 3) * 4 * away;
    const sl = d > 0 ? B.slopeL : B.slopeR;
    side += Math.min(ad, 600) * sl * (0.6 + 0.4 * n.fbm(x / 500, z / 500, 2));
    if (B.dunes) side += (n2.ridged(x / 140, z / 190, 3) - 0.6) * B.dunes * away;
    if (B.mtn) side += Math.max(0, n.ridged(x / 1100, z / 1100, 5) - 0.45) * 2 * B.mtn * smooth(150, 900, ad);
    if (B.mesas) {
      const m = n.fbm(x / 700 + 3, z / 700 - 2, 3);
      side += smooth(0.28, 0.34, m) * B.mesas * smooth(200, 400, ad);
    }
    if (B.volcano) {
      const vx = R.X[R.N >> 1] + 1800, vz = R.Z[R.N >> 1] + 1400;
      const vd = Math.hypot(x - vx, z - vz);
      side += Math.max(0, B.volcano * (1 - vd / 2200)) - Math.max(0, 260 * (1 - vd / 300));
    }
  }
  let h = er + side;
  // water side drops to below the water level
  const W = R.water;
  if (W && Math.sign(d) === W.side) {
    const drop = Math.min(ad, 70) * W.drop + Math.max(0, ad - 70) * W.drop * 0.5 * (0.8 + 0.4 * n.fbm(x / 400, z / 400, 2));
    h = Math.min(h, er - drop + n2.fbm(x / 70, z / 70) * 3);
    h = Math.max(h, W.level - 25);
  }
  // road shelf
  const inTunnel = R.T[i];
  if (!inTunnel) {
    const t = smooth(11, 26, ad);
    h = (er - 0.1) * (1 - t) + h * t;
  } else {
    if (ad < 17.5) h = er - 6;              // wide cut so terrain never pokes into the tube
    else h = Math.max(h, er + 28 + n.fbm(x / 60, z / 60) * 8 - Math.max(0, ad - 60) * 0.4);
  }
  // villages: flatten the side roads
  const F = R.F;
  if (F) {
    for (const v of F.villages) {
      const dx = x - v.x, dz = z - v.z;
      if (dx * dx + dz * dz > (v.len + 30) ** 2) continue;
      const t = dx * v.dx + dz * v.dz, dp = Math.abs(dx * -v.dz + dz * v.dx), at = Math.abs(t);
      if (at > v.len + 10 || dp > 16 || at < 7) continue;
      const ht = er + ((t > 0 ? v.h1 : v.h0) - er) * Math.min(1, at / v.len);
      h = ht - 0.05 + (h - ht + 0.05) * smooth(4.5, 14, dp) * (1 - smooth(4, 10, at) * 0) ;
    }
    // rivers and gorges
    if (F.rivers.length) {
      const rv = riverNear(R, x, z);
      if (rv) {
        const k = rv.kind === 'gorge' ? 2.8 : 0.33;
        const bed = rv.s - (rv.kind === 'gorge' ? 1.6 : 1.4);
        h = Math.min(h, bed + Math.max(0, rv.dr - rv.w * 0.5) * k);
        if (info) { info.river = rv; }
      }
    }
    for (const L of F.lakes) {
      const dx = x - L.x, dz = z - L.z, d2 = dx * dx + dz * dz;
      if (d2 > (L.r * 1.4 + 40) ** 2) continue;
      const d = Math.sqrt(d2), rr = lakeR(L, dx, dz);
      if (d < rr) h = Math.min(h, L.level - 0.6 - L.depth * (1 - (d / rr) ** 2));
      else h = Math.min(h, L.level + 0.35 + (d - rr) * 0.3);
    }
  }
  if (info) {
    info.ad = ad; info.d = d; info.i = i; info.rel = h - er; info.tunnel = inTunnel;
    info.forest = n.fbm(x / 380 + 7, z / 380 - 3, 3) + 0.15 * n2(x / 60, z / 60) - (B.forest || 0) * -1;
  }
  return h;
}

// ---------- features ----------
const VILLAGE_NAMES = ['Lipnik', 'Brezovica', 'Javorje', 'Smrekovec', 'Hrastje', 'Bukovje', 'Gozdnik', 'Jelovec', 'Borje', 'Topolje',
  'Vrbje', 'Dobrava', 'Podgora', 'Zagorje', 'Ravnice', 'Studenec', 'Polje', 'Kostanjevec', 'Javornik', 'Lesično', 'Breg', 'Gorica'];
const FEAT = {
  spruce: { lakes: 2, rivers: 1, gorge: 0.5, villages: 1, animals: 'cow' },
  leaf: { lakes: 1, rivers: 1, villages: 1, animals: 'sheep' },
  autumn: { lakes: 1, rivers: 1, villages: 1, animals: 'cow' },
  desert: {},
  canyon: { gorge: 0.9 },
  alpine: { lakes: 1, rivers: 1, gorge: 0.8, villages: 1, animals: 'cow' },
  coast: { villages: 1, lighthouse: 1, turbines: 6, boats: 8, gorge: 0.4, gulls: true },
  gravel: { lakes: 1, rivers: 1, villages: 1, turbines: 5, animals: 'sheep' },
  farmland: { lakes: 1, rivers: 1, villages: 2, turbines: 8, animals: 'cow' },
  winter: { lakes: 1, rivers: 1, villages: 1, frozen: true },
  volcanic: {},
  tropical: { villages: 1, lighthouse: 1, boats: 6, gulls: true },
  savanna: { turbines: 4 },
  mediterranean: { villages: 1, lighthouse: 1, boats: 8, gorge: 0.5, animals: 'sheep', gulls: true },
  lakeside: { rivers: 1, villages: 1, boats: 6, gorge: 0.5, animals: 'cow' },
};
export { FEAT };

function lakeR(L, dx, dz) {
  const a = (Math.atan2(dz, dx) / (Math.PI * 2) + 1) * 32, i = Math.floor(a), t = a - i;
  return L.rt[i % 32] * (1 - t) + L.rt[(i + 1) % 32] * t;
}

// nearest river point: {s: surface height, w: width, dr: distance, kind}
const RV = { s: 0, w: 0, dr: 0, kind: '', j: 0, r: 0 };
function riverNear(R, x, z) {
  const F = R.F, C = 32, cx = Math.floor(x / C), cz = Math.floor(z / C);
  let best = null, bd = Infinity;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const arr = F.rhash.get((cx + a) * 100003 + cz + b); if (!arr) continue;
    for (let k = 0; k < arr.length; k += 2) {
      const rv = F.rivers[arr[k]], j = arr[k + 1], dx = rv.X[j] - x, dz = rv.Z[j] - z, dd = dx * dx + dz * dz;
      if (dd < bd) { bd = dd; best = arr[k] * 1e6 + j; }
    }
  }
  if (best === null) return null;
  const ri = Math.floor(best / 1e6), j = best % 1e6, rv = F.rivers[ri];
  // refine on the two segments around j
  let dr = Math.sqrt(bd), s = rv.S[j], w = rv.W[j];
  for (const j2 of [j - 1, j + 1]) {
    if (j2 < 0 || j2 >= rv.n) continue;
    const ax = rv.X[j], az = rv.Z[j], bx = rv.X[j2], bz = rv.Z[j2], vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / l2, 0, 1), px = ax + vx * t - x, pz = az + vz * t - z, d = Math.hypot(px, pz);
    if (d < dr) { dr = d; s = rv.S[j] + (rv.S[j2] - rv.S[j]) * t; w = rv.W[j] + (rv.W[j2] - rv.W[j]) * t; }
  }
  const reach = rv.kind === 'gorge' ? w * 0.5 + 30 : w * 0.5 + 16;
  if (dr > reach) return null;
  RV.s = s; RV.w = w; RV.dr = dr; RV.kind = rv.kind; RV.j = j; RV.r = ri;
  return RV;
}

// water surface at (x, z) given terrain height h: {level, kind} or null
const WA = { level: 0, kind: '' };
export function waterAt(R, x, z, h) {
  if (R.water && h < R.water.level) { WA.level = R.water.level; WA.kind = 'sea'; return WA; }
  const F = R.F; if (!F) return null;
  for (const L of F.lakes) {
    if (h >= L.level) continue;
    const dx = x - L.x, dz = z - L.z;
    if (dx * dx + dz * dz < (lakeR(L, dx, dz) * 1.05 + 4) ** 2) { WA.level = L.level; WA.kind = L.frozen ? 'ice' : 'lake'; return WA; }
  }
  if (F.rivers.length) {
    const rv = riverNear(R, x, z);
    if (rv && h < rv.s && rv.dr < rv.w * 0.5 + 3) { WA.level = rv.s; WA.kind = F.frozen ? 'ice' : 'river'; return WA; }
  }
  return null;
}

function addFeatures(R) {
  const B = R.biome, def = R.def, fd = FEAT[B.id] || {}, r = mulberry32((def.seed * 4241 + 99) | 0);
  const F = { lakes: [], rivers: [], villages: [], bridges: [], turbines: [], boats: [], summits: [], lighthouse: null, rhash: new Map(), frozen: !!fd.frozen, animals: fd.animals || null, gulls: !!fd.gulls };
  const N = R.N, L = R.length, occ = new Uint8Array(N);
  const mark = (a, b) => { for (let i = Math.max(0, a); i <= Math.min(N - 1, b); i++) occ[i] = 1; };
  const free = (a, b) => { if (a < 150 || b > N - 150) return false; for (let i = a; i <= b; i++) if (occ[i]) return false; return true; };
  for (const [a, b] of R.tunnels) mark(a - 200, b + 200);
  for (let i = 0; i < N; i++) if (R.SW[i]) occ[i] = 1;
  mark(0, 300); mark(N - 300, N - 1);
  const straight = (i, w = 25) => i - w >= 0 && i + w < N && Math.abs(R.H[i + w] - R.H[i - w]) < 0.35;
  const pick = (pred, margin, tries = 200) => {
    for (let t = 0; t < tries; t++) { const i = 300 + Math.floor(r() * (N - 600)); if (straight(i) && free(i - margin, i + margin) && pred(i, t)) return i; }
    return -1;
  };
  R.F = F;   // terrainAt reads features as they are added
  const nz = makeNoise(def.seed * 13 + 5);

  // summits (for signs)
  for (let i = 300; i < N - 50; i += 25) {
    const a = Math.max(0, i - 750), b = Math.min(N - 1, i + 400);
    let mx = -Infinity, mn = Infinity; for (let k = a; k <= b; k += 5) { mx = Math.max(mx, R.E[k]); if (k <= i) mn = Math.min(mn, R.E[k]); }
    if (R.E[i] >= mx - 0.01 && R.E[i] - mn > 60 && (!F.summits.length || i - F.summits[F.summits.length - 1].i > 1000)) F.summits.push({ i, e: R.E[i] });
  }

  // villages (first: they like gentle road)
  const nv = fd.villages ? Math.max(1, Math.round(fd.villages * L / 9000)) : 0;
  for (let k = 0; k < nv; k++) {
    const i = pick(i => Math.abs(R.G[i]) < 4 && Math.abs(R.G[i + 60]) < 5 && Math.abs(R.G[i - 60]) < 5, 160);
    if (i < 0) break;
    mark(i - 160, i + 160);
    const h = R.H[i] + Math.PI / 2 + (r() - 0.5) * 0.5, dx = Math.cos(h), dz = Math.sin(h), len = 130;
    const v = { i, x: R.X[i], z: R.Z[i], dx, dz, len, name: VILLAGE_NAMES[Math.floor(r() * VILLAGE_NAMES.length)], half: 110 + r() * 90, h0: 0, h1: 0, houses: [], church: null, pier: null };
    const e = R.E[i];
    v.h1 = clamp(terrainAt(R, v.x + dx * len, v.z + dz * len), e - 12, e + 12);
    v.h0 = clamp(terrainAt(R, v.x - dx * len, v.z - dz * len), e - 12, e + 12);
    if (R.water) { if (R.water.side * Math.sign(dx * -Math.sin(R.H[i]) + dz * Math.cos(R.H[i])) > 0) { v.h1 = Math.max(v.h1, e - 3); v.h0 = Math.max(v.h0, e - 3); } }
    F.villages.push(v);
  }

  // rivers and gorges crossing the road
  const crossings = [];
  const nr = fd.rivers ? Math.max(1, Math.round(fd.rivers * L / 12000)) : 0;
  for (let k = 0; k < nr; k++) crossings.push('river');
  if (fd.gorge && def.profile !== 'flat' && L > 9000 && r() < fd.gorge) crossings.push('gorge');
  for (const kind of crossings) {
    const valley = i => { let mn = Infinity; for (let k = i - 100; k <= i + 100; k += 10) mn = Math.min(mn, R.E[k]); return R.E[i] <= mn + 1.5; };
    const i = pick((i, t) => kind === 'gorge' || t > 120 || valley(i), 220);
    if (i < 0) continue;
    mark(i - 220, i + 220);
    const D = kind === 'gorge' ? 30 + r() * 28 : 0;
    const dir = R.H[i] + Math.PI / 2 + (r() - 0.5) * 0.5, ux = Math.cos(dir), uz = Math.sin(dir);
    const side = [];
    const NR = { i: 0, d: 0, dist: 0 };
    for (const sg of [1, -1]) {
      const arr = [];
      for (let t = 8; t <= 1600; t += 8) {
        const m = 70 * nz(t / 260 + sg * 3, 1.7 + F.rivers.length) * smooth(0, 160, t);
        const x = R.X[i] + ux * t * sg - uz * m, z = R.Z[i] + uz * t * sg + ux * m;
        nearest(R, x, z, NR);
        if (t > 60 && NR.dist < (kind === 'gorge' ? 45 : 32)) break;
        arr.push([x, z, t * sg]);
      }
      side.push(arr);
    }
    const pts = [...side[1].reverse(), [R.X[i], R.Z[i], 0], ...side[0]];
    const n = pts.length;
    if (n < 30) continue;
    const X = new Float64Array(n), Z = new Float64Array(n), S = new Float32Array(n), W = new Float32Array(n);
    const w0 = kind === 'gorge' ? 7 : B.id === 'alpine' ? 7 + r() * 3 : 9 + r() * 7;
    for (let j = 0; j < n; j++) {
      X[j] = pts[j][0]; Z[j] = pts[j][1];
      const t = Math.abs(pts[j][2]), h0 = terrainAt(R, X[j], Z[j]);
      let s = h0 - (kind === 'gorge' ? D : 2.2);
      const atRoad = R.E[i] - (kind === 'gorge' ? D : 5);
      s = s * smooth(25, 110, t) + atRoad * (1 - smooth(25, 110, t));
      if (R.water) s = Math.max(s, R.water.level + 0.15);
      S[j] = s;
      const ends = Math.min(j, n - 1 - j) * 8;
      W[j] = w0 * clamp(ends / 160, 0.25, 1);
    }
    // smooth the surface along the river
    const S2 = new Float32Array(n);
    for (let j = 0; j < n; j++) { let a = 0, c = 0; for (let q = -6; q <= 6; q++) { const jj = j + q; if (jj >= 0 && jj < n) { a += S[jj]; c++; } } S2[j] = a / c; }
    const ci = side[1].length;
    const rv = { kind, n, X, Z, S: S2, W, ci, i, D };
    F.rivers.push(rv);
    const ri = F.rivers.length - 1;
    for (let j = 0; j < n; j++) {
      const key = Math.floor(X[j] / 32) * 100003 + Math.floor(Z[j] / 32);
      let a = F.rhash.get(key); if (!a) F.rhash.set(key, a = []); a.push(ri, j);
    }
    // bridge span where the ground drops away below the road
    let a = i, b = i;
    while (a > i - 120 && terrainAt(R, R.X[a], R.Z[a]) < R.E[a] - 0.7) a--;
    while (b < i + 120 && terrainAt(R, R.X[b], R.Z[b]) < R.E[b] - 0.7) b++;
    F.bridges.push({ i0: a - 3, i1: b + 3, kind, ri });
  }

  // lakes
  const nl = fd.lakes ? Math.max(1, Math.round(fd.lakes * L / 15000)) : 0;
  for (let k = 0; k < nl; k++) {
    for (let t = 0; t < 60; t++) {
      const i = 300 + Math.floor(r() * (N - 600));
      let sd = r() < 0.5 ? 1 : -1;
      if (R.water && sd === R.water.side) sd = -sd;
      const rl = 45 + r() * 90, off = rl + 45 + r() * 170;
      const cx = R.X[i] - Math.sin(R.H[i]) * off * sd, cz = R.Z[i] + Math.cos(R.H[i]) * off * sd;
      const NR = nearest(R, cx, cz, {});
      if (NR.dist < rl * 1.3 + 30) continue;
      if (F.lakes.some(o => Math.hypot(o.x - cx, o.z - cz) < o.r + rl + 80)) continue;
      if (F.rivers.length && riverNear(R, cx, cz)) continue;
      const rt = new Float32Array(32);
      for (let q = 0; q < 32; q++) { const a = q / 32 * Math.PI * 2; rt[q] = rl * (1 + 0.28 * nz(Math.cos(a) * 1.4 + k * 9, Math.sin(a) * 1.4 + 4)); }
      let lv = Infinity;
      for (let q = 0; q < 24; q++) { const a = q / 24 * Math.PI * 2, rr = rt[Math.round(q * 32 / 24) % 32]; for (const f of [1.1, 1.3]) lv = Math.min(lv, terrainAt(R, cx + Math.cos(a) * rr * f, cz + Math.sin(a) * rr * f)); }
      const lake = { x: cx, z: cz, r: rl, rt, level: lv - 0.7, depth: 3 + r() * 5, frozen: !!fd.frozen };
      if (R.water && lake.level < R.water.level + 2) continue;
      if (terrainAt(R, cx, cz) > lake.level + 60) continue;
      F.lakes.push(lake);
      break;
    }
  }

  // wind turbines on high ground
  if (fd.turbines) {
    const cand = [];
    for (let t = 0; t < 140; t++) {
      const i = Math.floor(r() * N), sd = R.water ? -R.water.side : r() < 0.5 ? 1 : -1, off = 260 + r() * 700;
      const x = R.X[i] - Math.sin(R.H[i]) * off * sd, z = R.Z[i] + Math.cos(R.H[i]) * off * sd;
      const h = terrainAt(R, x, z);
      if (waterAt(R, x, z, h) || nearest(R, x, z, {}).dist < 200) continue;
      cand.push({ x, z, h, rot: r() * 6.28, sc: 0.9 + r() * 0.25, score: h - R.E[i] + r() * 20 });
    }
    cand.sort((a, b) => b.score - a.score);
    const want = Math.round(fd.turbines * Math.max(1, L / 15000));
    for (const c of cand) { if (F.turbines.length >= want) break; if (F.turbines.every(o => Math.hypot(o.x - c.x, o.z - c.z) > 170)) F.turbines.push(c); }
  }

  // lighthouse on the shore
  if (fd.lighthouse && R.water) {
    for (let t = 0; t < 40 && !F.lighthouse; t++) {
      const i = 600 + Math.floor(r() * (N - 1200)), nx = -Math.sin(R.H[i]) * R.water.side, nz2 = Math.cos(R.H[i]) * R.water.side;
      let last = null;
      for (let d = 40; d < 500; d += 8) {
        const x = R.X[i] + nx * d, z = R.Z[i] + nz2 * d, h = terrainAt(R, x, z);
        if (h < R.water.level + 2.5) { if (last && last.d > 50) F.lighthouse = last; break; }
        last = { x, z, h, d };
      }
    }
  }

  // boats
  if (fd.boats && R.water) {
    for (let s = 800; s < L && F.boats.length < 30; s += 1100 + r() * 600) {
      const i = Math.floor(s / R.ds), off = 140 + r() * 600;
      const x = R.X[i] - Math.sin(R.H[i]) * off * R.water.side, z = R.Z[i] + Math.cos(R.H[i]) * off * R.water.side;
      if (terrainAt(R, x, z) < R.water.level - 2.5) F.boats.push({ x, z, level: R.water.level, rot: r() * 6.28, sail: r() < 0.6, ph: r() * 6 });
    }
  }
  for (const lk of F.lakes) if (!lk.frozen && lk.r > 60 && r() < 0.8) F.boats.push({ x: lk.x + (r() - 0.5) * lk.r * 0.5, z: lk.z + (r() - 0.5) * lk.r * 0.5, level: lk.level, rot: r() * 6.28, sail: false, ph: r() * 6, small: true });

  // village houses, church, pier (after rivers and lakes so houses stay dry)
  for (const v of F.villages) {
    const rv = mulberry32(v.i * 31 + def.seed);
    const ok = (x, z) => { const h = terrainAt(R, x, z); return !waterAt(R, x, z, h - 1.5) && Math.abs(h - R.E[nearest(R, x, z, {}).i]) < 9; };
    const n = -Math.sin(R.H[v.i]), m = Math.cos(R.H[v.i]);
    for (let s = -v.half; s < v.half; s += 17 + rv() * 10) {
      const i = clamp(v.i + Math.round(s / R.ds), 0, N - 1), hn = R.H[i];
      for (const sd of [-1, 1]) {
        if (R.water && sd === R.water.side && rv() < 0.7) continue;
        if (rv() < 0.2) continue;
        for (const row of [0, 1]) {
          if (row && rv() < 0.55) continue;
          const off = (row ? 38 + rv() * 14 : 15 + rv() * 9) * sd;
          const x = R.X[i] - Math.sin(hn) * off, z = R.Z[i] + Math.cos(hn) * off;
          if (Math.abs(((x - v.x) * -v.dz + (z - v.z) * v.dx)) < 13 && Math.abs((x - v.x) * v.dx + (z - v.z) * v.dz) < v.len) continue;
          if (!ok(x, z)) continue;
          v.houses.push({ x, z, rot: Math.PI / 2 - hn + (sd > 0 ? Math.PI : 0) + (rv() - 0.5) * 0.25, s: 6 + rv() * 3, i, row, sd });
        }
      }
    }
    // houses along the side road
    for (const sg of [1, -1]) for (let t = 30; t < v.len - 10; t += 20 + rv() * 10) for (const sd of [-1, 1]) {
      if (rv() < 0.35) continue;
      const x = v.x + v.dx * t * sg - v.dz * 13 * sd, z = v.z + v.dz * t * sg + v.dx * 13 * sd;
      if (nearest(R, x, z, {}).dist < 16 || !ok(x, z)) continue;
      v.houses.push({ x, z, rot: -Math.atan2(v.dz, v.dx) + (sd > 0 ? 0 : Math.PI), s: 6 + rv() * 3, side: true });
    }
    // church on a corner
    for (const sd of [1, -1]) {
      const x = v.x + v.dx * 30 * sd + Math.cos(R.H[v.i]) * 26, z = v.z + v.dz * 30 * sd + Math.sin(R.H[v.i]) * 26;
      if (ok(x, z) && nearest(R, x, z, {}).dist > 14) { v.church = { x, z, rot: Math.PI / 2 - R.H[v.i] }; break; }
    }
    if (v.church) v.houses = v.houses.filter(hs => Math.hypot(hs.x - v.church.x, hs.z - v.church.z) > 20);
    // pier for seaside villages
    if (R.water) {
      const nx = n * R.water.side, nzz = m * R.water.side;
      for (let d = 20; d < 400; d += 5) {
        const x = v.x + nx * d, z = v.z + nzz * d;
        if (terrainAt(R, x, z) < R.water.level + 0.3) { v.pier = { x, z, dx: nx, dz: nzz, len: 45, level: R.water.level }; break; }
      }
    }
  }
}

// vertex colour for terrain
export function groundColor(R, x, z, h, slope, info) {
  const B = R.biome, n = R.noise2;
  const v = n(x / 35, z / 35) * 0.5 + 0.5, v2 = n(x / 9, z / 9);
  let c = mix(B._grass, B._grass2, v);
  if (B.fields) {
    const fx = Math.floor((x * 0.8 + z * 0.6) / 110), fz = Math.floor((z * 0.8 - x * 0.6) / 70);
    const k = mulberry32(fx * 9176 + fz * 131)();
    const pal = [[0.49, 0.66, 0.31], [0.78, 0.70, 0.33], [0.62, 0.52, 0.32], [0.42, 0.60, 0.28], [0.86, 0.78, 0.40]];
    if (info.ad > 14) c = mix(c, pal[(k * pal.length) | 0], 0.8);
  }
  // forest floor tint (matches tree placement)
  if (B.forestTint && info.forest > 0) c = mix(c, [c[0] * 0.55, c[1] * 0.7, c[2] * 0.55], Math.min(1, info.forest * 3) * B.forestTint);
  if (B.canyon) {
    const band = Math.sin(h * 0.22 + n(x / 200, z / 200) * 2) * 0.5 + 0.5;
    c = mix(B._rock, [0.84, 0.55, 0.35], band * 0.6);
    if (slope < 0.25 && info.rel < 5) c = mix(c, B._grass, 0.6);
  }
  if (B.lava && v2 > 0.55 && slope < 0.4) c = mix(c, [0.55, 0.16, 0.06], (v2 - 0.55) * 2);
  // rock on steep slopes and high up
  const rockT = smooth(0.75, 1.3, slope) + (B.treeline ? smooth(B.treeline + 100, B.treeline + 300, h) : 0);
  if (rockT > 0) c = mix(c, B._rock, Math.min(1, rockT));
  // snow
  if (h > R.snowLine) c = mix(c, [0.95, 0.96, 0.98], smooth(R.snowLine, R.snowLine + 80, h) * (1 - smooth(1.1, 1.6, slope)));
  if (B.snowAll) c = mix(c, B._rock, smooth(1.0, 1.6, slope) * 0.8);
  // beach
  if (R.water && B._sand) c = mix(c, B._sand, 1 - smooth(R.water.level + 1, R.water.level + 5, h));
  // lake and river shores
  if (info.river && info.river.dr < info.river.w * 0.5 + 4 && R.F && info.river.kind !== 'gorge') c = mix(c, [0.55, 0.5, 0.4], 0.5);
  if (info.river && info.river.kind === 'gorge' && slope > 1.2) c = mix(c, B._rock, 0.8);
  // road shoulder
  if (!info.tunnel && info.ad < 5.5) c = mix(c, R.gravel ? [0.55, 0.45, 0.32] : [0.5, 0.48, 0.42], 0.35);
  const j = 1 + v2 * 0.06;
  return [c[0] * j, c[1] * j, c[2] * j];
}

// interpolated state along the route
export function pointAt(R, s, out) {
  const f = Math.max(0, Math.min(R.N - 1.001, s / R.ds)), i = Math.floor(f), t = f - i;
  out.x = R.X[i] + (R.X[i + 1] - R.X[i]) * t;
  out.z = R.Z[i] + (R.Z[i + 1] - R.Z[i]) * t;
  out.e = R.E[i] + (R.E[i + 1] - R.E[i]) * t;
  let dh = R.H[i + 1] - R.H[i];
  out.h = R.H[i] + dh * t;
  out.g = R.G[i] + (R.G[i + 1] - R.G[i]) * t;
  out.tunnel = R.T[i];
  out.i = i;
  return out;
}

// random route definition
export function randomDef(opts = {}) {
  const r = Math.random;
  const ids = Object.keys(BIOMES);
  const biome = opts.biome && opts.biome !== 'any' ? opts.biome : ids[(r() * ids.length) | 0];
  const profile = opts.profile && opts.profile !== 'any' ? opts.profile : ['flat', 'rolling', 'hilly', 'climb', 'pass', 'mountain'][(r() * 6) | 0];
  const seed = opts.seed || ((r() * 1e6) | 0);
  const adj = ['Silent', 'Golden', 'Windy', 'Hidden', 'Lonely', 'Bright', 'Misty', 'Wild', 'Old', 'Upper'];
  const noun = { spruce: 'Pines', leaf: 'Woods', autumn: 'Maples', desert: 'Dunes', canyon: 'Canyon', alpine: 'Pass', coast: 'Cliffs', gravel: 'Tracks',
    farmland: 'Fields', winter: 'Frost', volcanic: 'Crater', tropical: 'Lagoon', savanna: 'Plains', mediterranean: 'Coast', lakeside: 'Lake' }[biome];
  const rs = mulberry32(seed);
  return {
    name: opts.name || `${adj[(rs() * adj.length) | 0]} ${noun} #${seed % 1000}`,
    biome, seed, km: opts.km || 15 + ((r() * 25) | 0), profile,
    switchbacks: opts.switchbacks ?? (profile === 'climb' || profile === 'pass'),
    tunnels: opts.tunnels ?? (['alpine', 'coast', 'canyon', 'mediterranean', 'lakeside'].includes(biome) ? 1 + ((r() * 2) | 0) : 0),
    gravel: opts.gravel || false,
  };
}
