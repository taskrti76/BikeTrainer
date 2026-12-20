'use strict';
const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const fmt = s => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(r).padStart(2, '0');
};

// ---------- state ----------
let ftp = store.get('ftp', 200);
// display: units and text size
let UNITS = store.get('units', 'metric');
const IMP = () => UNITS === 'imperial';
const U = {
  d: (m, dec = 1) => (m / (IMP() ? 1609.344 : 1000)).toFixed(dec), du: () => (IMP() ? 'mi' : 'km'),
  v: mps => (mps * (IMP() ? 2.23694 : 3.6)).toFixed(1), vu: () => (IMP() ? 'mph' : 'km/h'),
  e: m => Math.round(IMP() ? m * 3.28084 : m), eu: () => (IMP() ? 'ft' : 'm'),
};
globalThis.ERG_UNITS = UNITS;
let TS = store.get('ts', 1.1);
const applyTS = () => { document.documentElement.style.setProperty('--ts', TS); globalThis.UI_TS = TS; };
applyTS();
const PRESETS = [
  { name: 'Endurance 60 min', text: '10m 40%-65%\n40m 65% @90\n10m 65%-40%' },
  { name: 'Sweet spot 3×12', text: '10m 40%-70%\n3x(12m 90% @90; 4m 55%)\n8m 55%-40%' },
  { name: 'VO2max 5×3', text: '12m 40%-75%\n5x(3m 115% @100; 3m 50%)\n10m 50%-40%' },
  { name: 'Over-unders', text: '10m 40%-70%\n3x(4x(1m 105%; 1m 95%); 5m 50%)\n10m 50%-40%' },
  { name: 'Ramp 100→350 W', text: '5m 100\n20m 100-350\n5m 100' },
];
// stored workouts are { name, tree }; older text ones are converted on load
let workouts = (store.get('workouts', null) || PRESETS).map(w => {
  if (w.tree) return w;
  try { return { name: w.name, tree: textToTree(w.text) }; } catch { return null; }
}).filter(Boolean);
const saveWorkouts = () => store.set('workouts', workouts);
saveWorkouts();
const KINDS = { warm: ['Warm-up', '#f59e0b'], work: ['Work', '#ef4444'], rec: ['Recovery', '#22c55e'], cool: ['Cool-down', '#3b82f6'] };

const live = { power: null, cad: null, hr: null, dataAt: 0, hrAt: 0, ph: [] };
let weight = store.get('weight', null);           // kg, null = not set
const wkg = w => (weight && w != null ? (w / weight).toFixed(2) + ' W/kg' : '');
// 3 s average power for display (raw value still recorded)
function power3s() {
  const now = performance.now();
  if (now - live.dataAt > 3000) return null;
  const xs = live.ph.filter(([t]) => now - t <= 3000).map(x => x[1]);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : live.power;
}
// soft start: hold light load until start cadence, then ramp to target
// ---------- virtual gears ----------
// Gears mode: resistance = road model. cadence x gear -> speed -> watts (rolling + air + gradient),
// sent to the trainer as an ERG target ~1.4x per second.
// gear ratio = chainring / cog. Gears are spaced evenly in % (geometric) from lowest to highest.
let GCFG = Object.assign({ n: 24, lo: 0.75, hi: 5.5, wheel: 2105 }, store.get('gearcfg', {}));
let GEARS = [], WHEEL = 2.105;
function buildGears() {
  GEARS = Array.from({ length: GCFG.n }, (_, i) => GCFG.lo * Math.pow(GCFG.hi / GCFG.lo, i / (GCFG.n - 1)));
  WHEEL = GCFG.wheel / 1000;
}
buildGears();
let MODE = store.get('mode', 'erg');                   // 'erg' | 'gears'
const G = { gear: Math.min(store.get('gear', 9), GEARS.length - 1), grade: 0, speed: 0, dist: 0, p: 0, cda: 1 };

function roadPower(v, grade) {
  const m = (weight || 75) + 9, g = 9.81, th = Math.atan(grade / 100);
  return ((0.004 * m * g * Math.cos(th) + m * g * Math.sin(th)) * v + 0.5 * 1.2 * 0.32 * (G.cda ?? 1) * v ** 3) / 0.975;
}
function gearPower(cad) {
  if (cad == null || cad < 15) { G.speed = 0; return 0; }
  const v = cad / 60 * GEARS[G.gear] * WHEEL;
  G.speed = v;
  return Math.max(0, Math.min(1500, Math.round(roadPower(v, G.grade))));
}
// World gears: resistance = road force at your current (simulated) speed × your pedalling speed in this gear.
// Force changes smoothly with gradient, drafting and speed; spinning faster than you are moving adds
// a little "accelerating" load, spinning slower than you roll (fast descents) makes it lighter.
const WG = { cad: null, p: 0, hintAt: 0 };
function worldGearPower(cadRaw, st, dt) {
  if (cadRaw == null || cadRaw < 15) { WG.cad = null; WG.p = 0; return 0; }
  WG.cad = WG.cad == null ? cadRaw : WG.cad + (cadRaw - WG.cad) * Math.min(1, dt / 0.8);
  const vp = WG.cad / 60 * GEARS[G.gear] * WHEEL, vs = st.v;
  const m = (weight || 75) + 9, th = Math.atan(st.gradeSm / 100);
  let F = m * 9.81 * (st.crr * Math.cos(th) + Math.sin(th)) + 0.5 * 1.2 * 0.32 * (1 - st.draftSm) * vs * vs;
  F += m * Math.max(-0.4, Math.min(0.1, (vp - vs) / 8));
  F = Math.max(F, 6);
  const raw = Math.min(1500, F * vp / 0.975);
  WG.p += (raw - WG.p) * Math.min(1, dt / 0.8);
  return Math.round(WG.p);
}
// virtual speed for ERG mode: flat-road speed that needs this power
function speedFromPower(p) {
  if (!p || p <= 0) return 0;
  let lo = 0, hi = 30;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (roadPower(mid, 0) < p) lo = mid; else hi = mid; }
  return lo;
}
// in World with a workout, +/- change intensity instead of gears
function worldShift(d) {
  if (MODE === 'world' && R.wk && !R.wkDone) { R.intensity = Math.max(50, Math.min(150, R.intensity + 5 * d)); toast('Intensity ' + R.intensity + '%'); return; }
  shift(d);
}
function shift(d) {
  G.gear = Math.max(0, Math.min(GEARS.length - 1, G.gear + d));
  store.set('gear', G.gear);
  toast('Gear ' + (G.gear + 1));
}
function setGrade(d) {
  G.grade = Math.max(-10, Math.min(20, G.grade + d));
  toast('Gradient ' + G.grade + '%');
}
function setMode(m) {
  if (m === MODE) return;
  MODE = m; store.set('mode', m);
  T.lastSent = null; resetSoft();
  if (T.ok) {
    if (m === 'gears' || (R.running && !R.paused)) cpWrite([0x07]).catch(() => {});
    else cpWrite([0x08, 0x01]).catch(() => {});      // ERG idle: release resistance until Start
  }
  toast(m === 'gears' ? 'Gears mode' : 'ERG mode');
}

let SOFT = Object.assign({ on: true, cad: 70, rate: 20, floor: 40, steps: true }, store.get('soft', {}));
const T = { dev: null, cp: null, ok: false, lastSent: null, lastSendAt: 0, q: Promise.resolve(), manualOff: false };
const H = { dev: null, manualOff: false };
const R = {
  name: 'Free ride', tree: null, wk: null, t: 0, running: false, paused: false,
  intensity: 100, manualW: store.get('manualW', 150), samples: [], lastTick: performance.now(), lastSample: 0, live: [], lastLive: 0,
};

// ---------- trainer (FTMS) ----------
const FTMS = 0x1826, CP = 0x2AD9, IBD = 0x2AD2, HRS = 0x180D, HRM = 0x2A37;

function setChip(id, state, name) {
  const el = $(id);
  el.className = 'chip ' + state;
  el.lastChild.textContent = name || { '#chipHR': 'HR', '#chipClick': 'Click' }[id] || 'Trainer';
}

function cpWrite(bytes) {
  const p = T.q.then(() => { const v = new Uint8Array(bytes); return T.cp.writeValueWithResponse ? T.cp.writeValueWithResponse(v) : T.cp.writeValue(v); });
  T.q = p.catch(() => {});
  return p;
}
const setPower = w => cpWrite([0x05, w & 0xff, (w >> 8) & 0xff]);

function parseIBD(dv) {
  const f = dv.getUint16(0, true);
  let i = 2;
  if (!(f & 0x01)) i += 2;            // instantaneous speed
  if (f & 0x02) i += 2;               // average speed
  if (f & 0x04) { live.cad = dv.getUint16(i, true) / 2; i += 2; }
  if (f & 0x08) i += 2;               // average cadence
  if (f & 0x10) i += 3;               // total distance
  if (f & 0x20) i += 2;               // resistance
  if (f & 0x40) {
    live.power = dv.getInt16(i, true); i += 2;
    live.ph.push([performance.now(), live.power]);
    if (live.ph.length > 40) live.ph.shift();
  }
  live.dataAt = performance.now();
}

async function setupTrainer() {
  setChip('#chipTrainer', 'connecting', 'Connecting…');
  const server = await T.dev.gatt.connect();
  const svc = await server.getPrimaryService(FTMS);
  T.cp = await svc.getCharacteristic(CP);
  T.cp.oncharacteristicvaluechanged = e => {
    const v = e.target.value;
    if (v.getUint8(0) === 0x80 && v.getUint8(2) !== 0x01)
      console.warn('FTMS op 0x' + v.getUint8(1).toString(16) + ' result ' + v.getUint8(2));
  };
  await T.cp.startNotifications();
  const ibd = await svc.getCharacteristic(IBD);
  ibd.oncharacteristicvaluechanged = e => parseIBD(e.target.value);
  await ibd.startNotifications();
  T.q = Promise.resolve();
  await cpWrite([0x00]);              // request control
  await cpWrite([0x07]);              // start / resume
  T.ok = true; T.lastSent = null;
  setChip('#chipTrainer', 'on', T.dev.name || 'Trainer');
}

async function connectTrainer() {
  if (T.ok) {
    if (!confirm('Disconnect trainer?')) return;
    T.manualOff = true; T.ok = false; T.dev.gatt.disconnect(); return;
  }
  try {
    T.dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [FTMS] }] });
    T.manualOff = false;
    T.dev.addEventListener('gattserverdisconnected', onTrainerLost);
    await setupTrainer();
  } catch (e) { setChip('#chipTrainer', ''); if (e.name !== 'NotFoundError') alert('Trainer: ' + e.message); }
}

async function onTrainerLost() {
  T.ok = false;
  setChip('#chipTrainer', '');
  if (T.manualOff) return;
  for (let i = 0; i < 15 && !T.ok && !T.manualOff; i++) {
    setChip('#chipTrainer', 'connecting', 'Reconnecting…');
    await sleep(2000);
    try { await setupTrainer(); return; } catch {}
  }
  if (!T.ok) setChip('#chipTrainer', '', 'Trainer lost');
}

// ---------- heart rate ----------
async function setupHR() {
  setChip('#chipHR', 'connecting', 'Connecting…');
  const server = await H.dev.gatt.connect();
  const c = await (await server.getPrimaryService(HRS)).getCharacteristic(HRM);
  c.oncharacteristicvaluechanged = e => {
    const v = e.target.value;
    live.hr = (v.getUint8(0) & 1) ? v.getUint16(1, true) : v.getUint8(1);
    live.hrAt = performance.now();
  };
  await c.startNotifications();
  setChip('#chipHR', 'on', H.dev.name || 'HR');
}

async function connectHR() {
  if (H.dev && H.dev.gatt.connected) {
    if (!confirm('Disconnect HR?')) return;
    H.manualOff = true; H.dev.gatt.disconnect(); return;
  }
  try {
    H.dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [HRS] }] });
    H.manualOff = false;
    H.dev.addEventListener('gattserverdisconnected', async () => {
      setChip('#chipHR', '');
      for (let i = 0; i < 15 && !H.manualOff; i++) {
        setChip('#chipHR', 'connecting', 'Reconnecting…');
        await sleep(2000);
        try { await setupHR(); return; } catch {}
      }
      setChip('#chipHR', '');
    });
    await setupHR();
  } catch (e) { setChip('#chipHR', ''); if (e.name !== 'NotFoundError') alert('HR: ' + e.message); }
}

// ---------- Zwift Click v1 (reverse-engineered, unencrypted) ----------
const ZC_SVC = '00000001-19ca-4651-86e5-fa29dcdd09d1';
const ZC_SVC2 = '0000fc82-0000-1000-8000-00805f9b34fb';   // newer firmware
const ZC_ASYNC = '00000002-19ca-4651-86e5-fa29dcdd09d1';
const ZC_RX = '00000003-19ca-4651-86e5-fa29dcdd09d1';      // we write
const ZC_TX = '00000004-19ca-4651-86e5-fa29dcdd09d1';      // it indicates
const C = { dev: null, manualOff: false, state: { plus: 1, minus: 1 }, log: [] };

const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join(' ');
function clickLog(src, b) {
  C.log.unshift(new Date().toLocaleTimeString() + ' ' + src + ': ' + hex(b));
  C.log.length = Math.min(C.log.length, 15);
  const el = $('#clickLog');
  if (el) el.textContent = C.log.join('\n');
}

// protobuf varint fields only (all Click messages use them)
function pbFields(b, i) {
  const f = {};
  while (i < b.length) {
    const key = b[i++], fn = key >> 3, wt = key & 7;
    if (wt !== 0) break;
    let v = 0, sh = 0, x;
    do { x = b[i++]; v |= (x & 0x7f) << sh; sh += 7; } while (x & 0x80 && i < b.length);
    f[fn] = v;
  }
  return f;
}

// ---------- Zwift Ride handlebar controllers (protocol as decoded by the open-source BikeControl app) ----------
// Only the LEFT controller is connected (Zwift manufacturer data 0x08); it reports both hoods.
// Message 0x23: protobuf { 1: ButtonMap (bit cleared = pressed), 3: repeated { 1: location, 2: analog value (sint32) } }
const RB = { LEFT: 0x1, UP: 0x2, RIGHT: 0x4, DOWN: 0x8, A: 0x10, B: 0x20, Y: 0x40, Z: 0x80,
  SUP_L: 0x100, SDN_L: 0x200, PWR_L: 0x400, ONOFF_L: 0x800, SUP_R: 0x1000, SDN_R: 0x2000, PWR_R: 0x4000, ONOFF_R: 0x8000 };
const RCFG = Object.assign({ layout: 'zwift', step: 1, repeat: true, paddles: true, dpad: true }, store.get('ridecfg', {}));
const RS = { down: 0, pad: [false, false], rep: null, repWait: null };
function pbAll(b, i, end) {
  const out = [];
  while (i < end) {
    let key = 0, sh = 0, x;
    do { x = b[i++]; key += (x & 0x7f) * 2 ** sh; sh += 7; } while (x & 0x80 && i < end);
    const fn = Math.floor(key / 8), wt = key % 8;
    if (wt === 0) { let v = 0; sh = 0; do { x = b[i++]; v += (x & 0x7f) * 2 ** sh; sh += 7; } while (x & 0x80 && i < end); out.push([fn, 0, v]); }
    else if (wt === 2) { let n = 0; sh = 0; do { x = b[i++]; n += (x & 0x7f) * 2 ** sh; sh += 7; } while (x & 0x80 && i < end); out.push([fn, 2, [i, i + n]]); i += n; }
    else break;
  }
  return out;
}
// what each button does: +1 = harder, -1 = easier, or a named action
function rideAction(bit) {
  const L = RCFG.layout === 'zwift';
  switch (bit) {
    case RB.SUP_L: return L ? -1 : 1;
    case RB.SDN_L: return -1;
    case RB.SUP_R: return 1;
    case RB.SDN_R: return L ? 1 : -1;
    case RB.UP: return RCFG.dpad ? 1 : null;
    case RB.DOWN: return RCFG.dpad ? -1 : null;
    case RB.A: return 'start';
    case RB.Y: return 'view';
    case RB.Z: return 'skip';
  }
  return null;
}
function rideDo(act) {
  if (typeof act === 'number') { for (let k = 0; k < RCFG.step; k++) clickPress(act > 0 ? 'plus' : 'minus', k > 0); return; }
  if (act === 'start') start();
  else if (act === 'view') { if (WORLD) WORLD.cycleView(); }
  else if (act === 'skip') { if (R.running && R.wk && !R.wkDone) skip(); }
}
function rideHold(act) {
  clearTimeout(RS.repWait); clearInterval(RS.rep);
  if (typeof act !== 'number' || !RCFG.repeat) return;
  RS.repWait = setTimeout(() => { RS.rep = setInterval(() => rideDo(act), 230); }, 450);
}
function onRideMsg(b) {
  const f = pbAll(b, 1, b.length);
  let map = 0xFFFFFFFF; const pads = [0, 0];
  for (const [fn, wt, v] of f) {
    if (fn === 1 && wt === 0) map = v;
    if (fn === 3 && wt === 2) {
      let loc = 0, val = 0;
      for (const [g, w2, u] of pbAll(b, v[0], v[1])) { if (g === 1 && w2 === 0) loc = u; if (g === 2 && w2 === 0) val = (u % 2 ? -(u + 1) / 2 : u / 2); }
      if (loc < 2) pads[loc] = val;
    }
  }
  const down = (~map) & 0xFFFF;                // pressed buttons
  const fresh = down & ~RS.down;
  for (let bit = 1; bit <= 0x8000; bit <<= 1) if (fresh & bit) { const act = rideAction(bit); if (act != null) { rideDo(act); rideHold(act); } }
  if ((RS.down & ~down) && !down) { clearTimeout(RS.repWait); clearInterval(RS.rep); }
  RS.down = down;
  // brake paddles: left = easier, right = harder
  for (let k = 0; k < 2; k++) {
    const on = Math.abs(pads[k]) >= 25;
    if (on && !RS.pad[k] && RCFG.paddles) { const act = k ? 1 : -1; rideDo(act); rideHold(act); }
    if (!on && RS.pad[k] && !down) { clearTimeout(RS.repWait); clearInterval(RS.rep); }
    RS.pad[k] = on;
  }
}

function onClickMsg(dv) {
  const b = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
  clickLog('async', b);
  if (b[0] === 0x23) { C.kind = 'ride'; onRideMsg(b); return; }
  if (b[0] === 0x37) {                       // button status: 0 = pressed, 1 = released
    const f = pbFields(b, 1);
    for (const [k, name] of [[1, 'plus'], [2, 'minus']]) {
      const v = f[k] ?? 0;                   // proto3 omits default 0
      if (v === 0 && C.state[name] !== 0) clickPress(name);
      C.state[name] = v;
    }
  } else if (b[0] === 0x19) {                // battery
    const f = pbFields(b, 1);
    if (f[1] != null) setChip('#chipClick', 'on', (C.kind === 'ride' ? 'Ride ' : 'Click ') + f[1] + '%');
  }
}

function clickPress(name, quiet) {
  const d = name === 'plus' ? 1 : -1;
  if (MODE === 'gears' || MODE === 'world') worldShift(d);
  else if (R.wk) { R.intensity = Math.max(50, Math.min(150, R.intensity + 5 * d)); toast('Intensity ' + R.intensity + '%'); }
  else { man(10 * d); toast(R.manualW + ' W'); }
  if (navigator.vibrate && !quiet) navigator.vibrate(30);
}

let toastT = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.style.opacity = 1;
  clearTimeout(toastT); toastT = setTimeout(() => { el.style.opacity = 0; }, 1200);
}

async function setupClick() {
  setChip('#chipClick', 'connecting', 'Connecting…');
  const server = await C.dev.gatt.connect();
  C.kind = /ride/i.test(C.dev.name || '') ? 'ride' : 'click';
  let svc;
  try { svc = await server.getPrimaryService(ZC_SVC2); } catch {
    try { svc = await server.getPrimaryService(ZC_SVC); } catch (e) {
      if (C.kind === 'ride') throw new Error('Button service not found. A Zwift Ride V2 (firmware 1.3 or newer) hides it until it has been unlocked in Zwift or ROUVY. Pair it there once, close that app, then connect here again. Also make sure you picked the LEFT controller.');
      throw e;
    }
  }
  const asyncC = await svc.getCharacteristic(ZC_ASYNC);
  const rx = await svc.getCharacteristic(ZC_RX);
  asyncC.oncharacteristicvaluechanged = e => onClickMsg(e.target.value);
  await asyncC.startNotifications();
  try {
    const tx = await svc.getCharacteristic(ZC_TX);
    tx.oncharacteristicvaluechanged = e => {
      const v = e.target.value; clickLog('tx', new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    };
    await tx.startNotifications();
  } catch (e) { clickLog('tx-err', new TextEncoder().encode(e.message)); }
  await rx.writeValue(new TextEncoder().encode('RideOn'));    // handshake
  C.state = { plus: 1, minus: 1 }; RS.down = 0; RS.pad = [false, false];
  setChip('#chipClick', 'on', C.kind === 'ride' ? 'Zwift Ride' : 'Click');
}

async function connectClick(ride) {
  if (C.dev && C.dev.gatt.connected) {
    if (!confirm('Disconnect ' + (C.kind === 'ride' ? 'Zwift Ride' : 'Click') + '?')) return;
    C.manualOff = true; C.dev.gatt.disconnect(); return;
  }
  try {
    if (ride === true) {
      // only the left Ride controller (manufacturer data 0x08) – it carries both hoods
      try {
        C.dev = await navigator.bluetooth.requestDevice({ filters: [{ manufacturerData: [{ companyIdentifier: 0x094a, dataPrefix: new Uint8Array([0x08]) }] }], optionalServices: [ZC_SVC, ZC_SVC2] });
      } catch (e) {
        if (e.name === 'NotFoundError') throw e;
        C.dev = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'Zwift Ride' }], optionalServices: [ZC_SVC, ZC_SVC2] });
      }
    } else C.dev = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'Zwift' }, { manufacturerData: [{ companyIdentifier: 0x094a }] }],
      optionalServices: [ZC_SVC, ZC_SVC2],
    });
    C.manualOff = false;
    C.dev.addEventListener('gattserverdisconnected', async () => {
      setChip('#chipClick', '');
      for (let i = 0; i < 15 && !C.manualOff; i++) {
        setChip('#chipClick', 'connecting', 'Reconnecting…');
        await sleep(2000);
        try { await setupClick(); return; } catch {}
      }
      setChip('#chipClick', '');
    });
    await setupClick();
  } catch (e) { setChip('#chipClick', ''); if (e.name !== 'NotFoundError') alert((C.kind === 'ride' ? 'Zwift Ride: ' : 'Click: ') + e.message); }
}

// ---------- ride engine ----------
const fresh = (v, at) => (v != null && performance.now() - at < 3000 ? v : null);

function stepAt(t) {
  const st = R.wk.steps;
  for (let k = 0; k < st.length; k++) if (t < st[k].start + st[k].dur) return k;
  return -1;
}

function targetNow() {
  if (!R.wk) return R.manualW;
  const k = stepAt(R.t);
  if (k < 0) return R.manualW;
  const s = R.wk.steps[k];
  const f = (R.t - s.start) / s.dur;
  return Math.max(0, Math.round((s.p0 + (s.p1 - s.p0) * f) * R.intensity / 100));
}

// returns watts actually sent to trainer; sets R.softMsg for display
function softTarget(raw, dt) {
  R.softMsg = '';
  if (!SOFT.on) { R.eff = raw; R.spun = true; return raw; }
  const cad = fresh(live.cad, live.dataAt), pw = fresh(live.power, live.dataAt);
  // without cadence data fall back to power: pedalling = power > 30 W
  const fastEnough = cad != null ? cad >= SOFT.cad : (pw != null && pw > 30);
  const stopped = cad != null ? cad < SOFT.cad / 2 : (pw == null || pw < 10);
  const low = Math.min(raw, Math.round(raw * SOFT.floor / 100));
  if (stopped) R.spun = false;
  if (!R.spun && fastEnough) R.spun = true;
  if (!R.spun) {
    R.eff = low;
    R.softMsg = `Spin up to ${SOFT.cad} rpm`;
    return low;
  }
  if (raw <= R.eff) { R.eff = raw; R.ramping = false; }
  else if (R.ramping || SOFT.steps) {
    R.ramping = true;
    R.eff = Math.min(raw, Math.max(R.eff, low) + SOFT.rate * dt);
    if (R.eff >= raw) R.ramping = false;
  } else R.eff = raw;
  if (R.eff < raw) R.softMsg = `Ramping → ${Math.round(R.eff)} W`;
  return Math.round(R.eff);
}
const resetSoft = () => { R.eff = 0; R.spun = false; R.ramping = true; };

function loadWorkout(w) {
  if (R.running && !confirm('Ride in progress. Replace it?')) return false;
  if (R.running) finish(false);
  try {
    R.wk = w ? treeToSteps(w.tree, ftp) : null;
  } catch (e) { alert(e.message); return false; }
  R.name = w ? w.name : 'Free ride'; R.tree = w ? w.tree : null;
  R.t = 0; R.intensity = 100; R.samples = [];
  showTab('ride');
  return true;
}

let wakeLock = null;
async function keepAwake() { try { wakeLock = await navigator.wakeLock.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && R.running) keepAwake();
});

function start() {
  if (R.running && !R.paused) {               // pause
    R.paused = true;
    if (T.ok) cpWrite([0x08, 0x02]).catch(() => {});
    return;
  }
  if (R.running && R.paused) {                // resume
    R.paused = false; T.lastSent = null; resetSoft();
    if (T.ok) cpWrite([0x07]).catch(() => {});
    return;
  }
  if (!T.ok && !(MODE === 'world' && WSET.demo) && !confirm('Trainer not connected. Start anyway?')) return;
  R.t = 0; R.samples = []; R.running = true; R.paused = false; G.dist = 0;
  R.startedAt = Date.now(); T.lastSent = null; resetSoft();
  if (T.ok) cpWrite([0x07]).catch(() => {});
  keepAwake();
}

function finish(ask = true) {
  if (!R.running) return;
  if (ask && !confirm('Stop ride?')) return;
  R.running = false; R.paused = false;
  if (T.ok && MODE === 'erg') cpWrite([0x08, 0x01]).catch(() => {});   // stop: releases ERG (gears keep riding)
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  if (R.samples.length > 10) {
    store.set('lastRide', { name: R.name, samples: R.samples });
    renderLast();
  }
}

function clearGraph() {
  if (R.running) return toast('Stop the ride first');
  R.live = []; R.samples = []; R.t = 0; G.dist = 0; lastChart = 0;
  toast('Graph cleared');
}

function skip() {
  if (!R.wk || !R.running) return;
  const k = stepAt(R.t);
  if (k >= 0) R.t = R.wk.steps[k].start + R.wk.steps[k].dur;
}

function tick() {
  const now = performance.now();
  const dt = (now - R.lastTick) / 1000;
  R.lastTick = now;
  if (now - R.lastLive >= 1000) {
    R.lastLive = now;
    R.live.push(fresh(live.power, live.dataAt));
    if (R.live.length > 600) R.live.shift();
  }
  if (R.running && !R.paused) {
    R.t += dt;
    G.dist += G.speed * dt;
    if (now - R.lastSample >= 1000) {
      R.lastSample = now;
      R.samples.push({
        ts: Date.now(), t: Math.round(R.t),
        p: fresh(live.power, live.dataAt), c: fresh(live.cad, live.dataAt),
        hr: fresh(live.hr, live.hrAt), tg: MODE === 'gears' || (MODE === 'world' && !(R.wk && !R.wkDone)) ? G.p : targetNow(), d: Math.round(G.dist),
      });
    }
    if (R.wk && !R.wkDone && R.t >= R.wk.total) {
      if (MODE === 'world') { R.wkDone = true; T.lastSent = null; showHudMsg('Workout done 💪 Free ride to the finish', 4000); }
      else finish(false);
    }
  }
  const raw = targetNow();
  let tgt;
  const worldErg = MODE === 'world' && R.wk && !R.wkDone;
  if (MODE === 'world' && WORLD) {
    // free ride: resistance from the route gradient, your gear and drafting; workout: ERG target
    const st = WORLD.state();
    G.grade = Math.round(st.gradeEff * 10) / 10; G.cda = 1 - st.draft;
    if (worldErg) { tgt = R.running && !R.paused ? softTarget(raw, dt) : raw; if (!R.running || R.paused) R.softMsg = ''; }
    else {
      const cad = fresh(live.cad, live.dataAt);
      tgt = G.p = worldGearPower(cad, st, dt); R.softMsg = '';
      // gentle shifting hints
      if (R.running && now - WG.hintAt > 20000 && cad != null) {
        if (tgt > Math.max(ftp * 1.4, ftp + 150) && cad < 72 && G.gear > 0) { WG.hintAt = now; showHudMsg('Heavy gear — shift down (−)', 2500); }
        else if (cad > 108 && G.gear < GEARS.length - 1) { WG.hintAt = now; showHudMsg('Spinning fast — shift up (+)', 2500); }
      }
    }
    G.speed = st.v; G.dist = Math.max(0, st.s - 6);
    worldHud(st, raw);
  } else if (MODE === 'gears') {
    G.cda = 1;
    tgt = G.p = gearPower(fresh(live.cad, live.dataAt));
    R.softMsg = '';
  } else {
    tgt = R.running && !R.paused ? softTarget(raw, dt) : raw;
    if (!R.running || R.paused) R.softMsg = '';
    G.speed = speedFromPower(fresh(live.power, live.dataAt));
  }
  // gears: resistance always follows (also before Start); ERG: only while riding
  const active = T.ok && !R.paused && (R.running || MODE === 'gears' || (MODE === 'world' && !worldErg));
  if (active && tgt !== T.lastSent && now - T.lastSendAt >= (MODE !== 'erg' && !worldErg ? 700 : 1000)) {
    T.lastSent = tgt; T.lastSendAt = now;
    setPower(tgt).catch(e => console.warn(e));
  }
  render(raw);
}

// ---------- chart ----------
function zoneColor(w) {
  const r = w / ftp;
  return ZC[zoneOf(w)];
}

function sizeCanvas(cv) {
  const dpr = window.devicePixelRatio || 1;
  if (!cv.dataset.h) cv.dataset.h = cv.getAttribute('height');
  let h;
  if (cv.dataset.fill) h = Math.max(120, cv.parentElement.clientHeight);
  else {
    h = cv.dataset.hd && matchMedia('(min-width: 900px)').matches ? +cv.dataset.hd : +cv.dataset.h;
    cv.style.height = h + 'px';
  }
  const w = cv.clientWidth;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

function drawChart(cv, wk, t, samples, mini) {
  const { g, w, h } = sizeCanvas(cv);
  g.clearRect(0, 0, w, h);
  if (!wk && !(samples && samples.length) && !mini) {
    g.fillStyle = '#8a92a4'; g.font = '13px system-ui'; g.textAlign = 'center';
    g.fillText('Free ride: power trace appears here', w / 2, h / 2);
    return;
  }
  let total, maxP = 0;
  if (wk) {
    total = wk.total;
    for (const s of wk.steps) maxP = Math.max(maxP, s.p0, s.p1);
  } else {
    total = Math.max(600, (samples.length ? samples[samples.length - 1].t : 0) + 60);
  }
  for (const s of samples || []) if (s.p) maxP = Math.max(maxP, s.p);
  maxP = Math.max(maxP * 1.1, mini ? 0 : ftp * 1.15, 100);
  const top = mini ? 2 : 34;   // room for legend
  const X = v => v / total * w, Y = p => h - p / maxP * (h - top);
  if (wk) {
    for (const s of wk.steps) {
      g.fillStyle = zoneColor((s.p0 + s.p1) / 2);
      g.globalAlpha = .55;
      g.beginPath();
      g.moveTo(X(s.start), h); g.lineTo(X(s.start), Y(s.p0));
      g.lineTo(X(s.start + s.dur), Y(s.p1)); g.lineTo(X(s.start + s.dur), h);
      g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
  }
  if (mini) return;
  // watt grid + time labels
  g.font = '11px system-ui'; g.fillStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 1;
  const wStep = maxP > 600 ? 200 : 100;
  g.textAlign = 'left';
  for (let p = wStep; p < maxP; p += wStep) {
    g.strokeStyle = 'rgba(255,255,255,.06)';
    g.beginPath(); g.moveTo(0, Y(p)); g.lineTo(w, Y(p)); g.stroke();
    if (h > 100) g.fillText(p + ' W', 4, Y(p) - 3);
  }
  if (h > 100) {
    const tStep = total > 5400 ? 1800 : total > 1800 ? 600 : 300;
    g.textAlign = 'center';
    for (let s = tStep; s < total; s += tStep) g.fillText(Math.round(s / 60) + "'", X(s), h - 4);
  }
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.setLineDash([4, 4]);
  g.beginPath(); g.moveTo(0, Y(ftp)); g.lineTo(w, Y(ftp)); g.stroke(); g.setLineDash([]);
  g.textAlign = 'right'; g.fillText('FTP ' + ftp, w - 6, Y(ftp) + 13);
  if (samples && samples.some(s => s.hr)) {
    // heart rate on its own scale (60–200 bpm) across the full height
    const YH = b => h - (b - 60) / 140 * (h - 10);
    g.strokeStyle = 'rgba(248,113,113,.85)'; g.lineWidth = 1.5; g.beginPath();
    let st = false;
    for (const s of samples) {
      if (!s.hr) { st = false; continue; }
      if (!st) { g.moveTo(X(s.t), YH(s.hr)); st = true; } else g.lineTo(X(s.t), YH(s.hr));
    }
    g.stroke();
  }
  if (samples && samples.length) {
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath();
    let started = false;
    for (const s of samples) {
      if (s.p == null) { started = false; continue; }
      if (!started) { g.moveTo(X(s.t), Y(s.p)); started = true; } else g.lineTo(X(s.t), Y(s.p));
    }
    g.stroke();
  }
  if (t != null) {
    g.strokeStyle = getComputedStyle(document.body).getPropertyValue('--ac').trim() || '#3DB8FF'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(X(t), 0); g.lineTo(X(t), h); g.stroke();
  }
}

// ---------- render ----------
function setBig(id, v, unit) { $(id).innerHTML = (v == null ? '--' : Math.round(v)) + (unit ? '<small> ' + unit + '</small>' : ''); }

let lastChart = 0;
const ZC = ['#6B7280', '#3B82F6', '#22C55E', '#EAB308', '#F97316', '#EF4444'];
const zoneOf = w => { const r = w / ftp; return r < .55 ? 0 : r < .75 ? 1 : r < .9 ? 2 : r < 1.05 ? 3 : r < 1.2 ? 4 : 5; };
let maxHr = store.get('maxhr', 190);
let segsFor = null, ladderN = 0;
const setTxt = (id, v) => { const el = $(id); if (el.textContent !== v) el.textContent = v; };

function buildSegs() {
  const box = $('#vSegs');
  box.innerHTML = '';
  box.classList.toggle('free', !R.wk);
  if (R.wk) for (const s of R.wk.steps) {
    const d = document.createElement('div');
    d.style.flexGrow = s.dur;
    d.innerHTML = `<i style="background:${ZC[zoneOf((s.p0 + s.p1) / 2)]}"></i>`;
    box.appendChild(d);
  }
  segsFor = R.wk;
}
function buildLadder() {
  $('#vLadder').innerHTML = GEARS.map((_, i) => `<div style="height:${(20 + i / (GEARS.length - 1) * 80).toFixed(0)}%"></div>`).join('');
  ladderN = GEARS.length;
}

function render(tgt) {
  const gears = MODE === 'gears';
  document.body.classList.toggle('gears', gears);
  document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.m === MODE));
  const p3 = power3s(), cad = fresh(live.cad, live.dataAt), hr = fresh(live.hr, live.hrAt);
  const pedalling = (p3 || 0) > 20;
  const hint = !R.running && pedalling ? 'Press Start to begin recording' : '';

  // hero
  $('#heroErg').hidden = gears; $('#heroGear').hidden = !gears;
  if (gears) {
    if (ladderN !== GEARS.length) buildLadder();
    setTxt('#vGear', String(G.gear + 1)); setTxt('#vGearOf', '/ ' + GEARS.length);
    const r = GEARS[G.gear];
    setTxt('#vGearRatio', 'ratio ' + r.toFixed(2) + ' ≈ 50×' + Math.round(50 / r));
    [...$('#vLadder').children].forEach((d, i) => { d.className = i === G.gear ? 'cur' : i < G.gear ? 'lo' : ''; });
    setTxt('#vRes', String(G.p)); setTxt('#vSpd', U.v(G.speed)); setTxt('#vGr', String(G.grade));
    setTxt('#vGoal', hint || (R.wk ? 'Workout goal ' + tgt + ' W' + (weight ? ' · ' + (tgt / weight).toFixed(2) + ' W/kg' : '') : ''));
  } else {
    setTxt('#vTarget', String(tgt));
    setTxt('#vTargetSub', [Math.round(tgt / ftp * 100) + '% FTP', wkg(tgt)].filter(Boolean).join(' · '));
    setTxt('#vBadge', R.wk ? 'ERG · intensity ' + R.intensity + '%' : 'ERG · free ride');
    setTxt('#vSoft', R.softMsg || hint);
  }
  // actual vs target (target = ERG target, or workout goal in gears)
  const ref = gears ? (R.wk ? tgt : null) : tgt;
  $('#vDev').style.display = ref ? '' : 'none';
  $('#vDev').style.visibility = p3 != null ? 'visible' : 'hidden';
  if (ref && p3 != null) {
    const dev = (p3 - ref) / ref;
    $('#vKnob').style.left = (50 + Math.max(-1, Math.min(1, dev / 0.2)) * 50) + '%';
    const d = Math.round(p3 - ref);
    setTxt('#vDevTxt', Math.round(p3) + ' W · ' + (d >= 0 ? '+' : '−') + Math.abs(d) + ' W');
  }

  // power
  $('#vPower').innerHTML = (p3 == null ? '--' : Math.round(p3)) + '<small> W</small>';
  setTxt('#vPowerSub', p3 == null ? '' : [wkg(p3), gears ? Math.round(p3 / ftp * 100) + '% FTP' : ''].filter(Boolean).join(' · '));
  const sp = R.live.slice(-60).filter(v => v != null);
  if (sp.length > 1) {
    const mx = Math.max(...sp, 50) * 1.1;
    $('#vSpark').setAttribute('d', sp.map((v, i) => (i ? 'L' : 'M') + (i / (sp.length - 1) * 120).toFixed(1) + ' ' + (26 - v / mx * 24).toFixed(1)).join(' '));
  }
  // cadence
  $('#vCad').innerHTML = (cad == null ? '--' : Math.round(cad)) + '<small> rpm</small>';
  $('#vCadBar').style.width = Math.min(100, (cad || 0) / 120 * 100) + '%';
  // heart rate
  $('#vHR').innerHTML = (hr == null ? '--' : hr) + '<small> bpm</small>';
  const hrs = R.samples.filter(x => x.hr);
  setTxt('#vHRSub', hrs.length ? 'avg ' + Math.round(hrs.reduce((a, x) => a + x.hr, 0) / hrs.length) + ' · max ' + Math.max(...hrs.map(x => x.hr)) : (hr ? Math.round(hr / maxHr * 100) + '% of max' : ''));
  const z = hr ? Math.max(0, Math.min(4, Math.floor((hr / maxHr - 0.5) * 10))) : -1;
  [...$('#vZones').children].forEach((d, i) => d.classList.toggle('on', i === z));
  setTxt('#vHRz', z >= 0 ? 'Z' + (z + 1) : '');
  $('#vHRz').style.color = z >= 0 ? ['#9CA3AF', '#60A5FA', '#FBBF24', '#F97316', '#EF4444'][z] : '';

  // step tile / distance tile, strip
  if (segsFor !== R.wk) buildSegs();
  let next = '', cadT = '';
  const ring = $('#vRing');
  if (R.wk) {
    const k = stepAt(R.t);
    const segEls = $('#vSegs').children;
    for (let i = 0; i < segEls.length; i++) {
      const s = R.wk.steps[i];
      segEls[i].firstChild.style.width = (R.t >= s.start + s.dur ? 100 : R.t <= s.start ? 0 : (R.t - s.start) / s.dur * 100) + '%';
    }
    $('#vRingSvg').style.display = '';
    if (k >= 0) {
      const s = R.wk.steps[k], col = ZC[zoneOf((s.p0 + s.p1) / 2)];
      const kn = (KINDS[s.kind] || ['Step', '#fff']);
      setTxt('#vSegLbl', kn[0] + ' · step ' + (k + 1) + '/' + R.wk.steps.length);
      $('#vSegLbl').style.color = kn[1];
      setTxt('#vSeg', fmt(s.start + s.dur - R.t));
      setTxt('#vSegSub', 'left of ' + fmt(s.dur));
      ring.style.stroke = col;
      ring.setAttribute('stroke-dashoffset', (238.8 * (1 - (R.t - s.start) / s.dur)).toFixed(1));
      if (s.cad) cadT = 'target ' + s.cad + ' rpm';
      const n = R.wk.steps[k + 1];
      if (n) {
        const w0 = Math.round(n.p0 * R.intensity / 100), w1 = Math.round(n.p1 * R.intensity / 100);
        next = `Next: ${(KINDS[n.kind] || [''])[0]} ${w0 === w1 ? w0 : w0 + '→' + w1} W for ${fmt(n.dur)}`;
      } else next = 'Last step';
    } else { setTxt('#vSeg', 'done'); setTxt('#vSegSub', ''); }
  } else {
    $('#vRingSvg').style.display = 'none';
    setTxt('#vSegLbl', 'Distance'); $('#vSegLbl').style.color = 'var(--mu)';
    $('#vSeg').innerHTML = (G.dist / 1000).toFixed(2) + '<small> km</small>';
    setTxt('#vSegSub', R.t > 5 ? 'avg ' + U.v(G.dist / R.t) + ' ' + U.vu() : U.v(G.speed) + ' ' + U.vu() + ' now');
  }
  setTxt('#vCadT', cadT || (gears ? 'faster = more watts' : ''));
  setTxt('#vName', R.name + (R.paused ? ' · paused' : ''));
  setTxt('#vNext', next || (R.running ? 'Recording' : 'Not recording'));
  setTxt('#vEl', fmt(R.t));
  setTxt('#vTot', R.wk ? fmt(R.wk.total) : U.d(G.dist, 2) + ' ' + U.du());

  // dock
  const lab = !R.running ? 'Start' : R.paused ? 'Resume' : 'Pause';
  if ($('#btnStart').dataset.l !== lab) {
    $('#btnStart').dataset.l = lab;
    $('#btnStart').innerHTML = (lab === 'Pause'
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="1.5"/><rect x="14" y="4" width="5" height="16" rx="1.5"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"/></svg>') + lab;
  }
  setTxt('#vInt', R.intensity + '%');
  setTxt('#vManW', R.manualW + ' W');
  setTxt('#vGearSt', String(G.gear + 1));
  setTxt('#vGrade', G.grade + '%');
  $('#rowInt').style.display = R.wk && !gears ? '' : 'none';
  $('#rowMan').style.display = R.wk || gears ? 'none' : '';
  $('#rowGear').style.display = gears ? '' : 'none';
  $('#btnSkip').style.display = R.wk ? '' : 'none';
  setTxt('#vMode', gears ? 'Click: shift' : R.wk ? 'Click: intensity ±5%' : 'Click: ±10 W');
  setTxt('#vKeys', gears ? ' · Space start/pause · ← → shift · ↑ ↓ gradient · G ERG' : ' · Space start/pause · ← → ' + (R.wk ? 'intensity' : '±5 W') + (R.wk ? ' · S skip' : '') + ' · G gears');

  const now = performance.now();
  if (now - lastChart > 1000 && $('#ride').classList.contains('act')) {
    lastChart = now;
    const pre = !R.running && !R.samples.length;
    const trace = pre ? R.live.map((p, i) => ({ t: i, p })) : R.samples;
    drawChart($('#cvRide'), R.wk, R.wk ? R.t : null, R.wk && pre ? [] : trace);
  }
}

// ---------- workouts tab ----------
let editIdx = -1;
function renderList() {
  const el = $('#wkList');
  el.innerHTML = '';
  workouts.forEach((w, i) => {
    let info = '';
    try { const s = workoutStats(treeToSteps(w.tree, ftp)); info = `${fmt(s.total)} · avg ${Math.round(s.avg)} W · ${Math.round(s.kj)} kJ`; }
    catch (e) { info = 'Error: ' + e.message; }
    const row = document.createElement('div');
    row.className = 'wk' + (ed && i === editIdx ? ' sel' : '');
    row.innerHTML = `<div class="n"></div><canvas height="34"></canvas><button class="b p">Ride</button><button class="b">Edit</button><button class="b d" aria-label="Delete">✕</button>`;
    row.querySelector('.n').innerHTML = '<span></span><div></div>';
    row.querySelector('.n span').textContent = w.name;
    row.querySelector('.n div').textContent = info;
    const [bRide, bEdit, bDel] = row.querySelectorAll('button');
    bRide.onclick = () => loadWorkout(w);
    bEdit.onclick = () => openEditor(i);
    bDel.onclick = () => {
      if (!confirm('Delete "' + w.name + '"?')) return;
      workouts.splice(i, 1); saveWorkouts();
      if (ed && editIdx === i) closeEditor(); else { if (ed && editIdx > i) editIdx--; renderList(); }
    };
    el.appendChild(row);
    try { drawChart(row.querySelector('canvas'), treeToSteps(w.tree, ftp), null, null, true); } catch {}
  });
  if (!workouts.length) el.innerHTML = '<div class="empty">No workouts. Tap + New.</div>';
}

// ---------- block editor (Garmin-style) ----------
let ed = null;            // { name, tree } being edited (deep copy)
let openPath = null;      // path of expanded step, e.g. "1.0"

const clone = o => JSON.parse(JSON.stringify(o));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function nodeAt(path) {
  const ps = path.split('.').map(Number);
  let arr = ed.tree, n;
  for (let i = 0; i < ps.length; i++) { n = arr[ps[i]]; if (i < ps.length - 1) arr = n.items; }
  return { arr, i: ps[ps.length - 1], n };
}

function stepSummary(n) {
  const u = n.unit === '%' ? '% FTP' : ' W';
  const asW = v => (n.unit === '%' ? ` (${Math.round(v * ftp / 100)} W)` : '');
  const tg = n.ramp ? `${n.p0} → ${n.p1}${u}` : `${n.p0}${u}${asW(n.p0)}`;
  return `${fmt(n.dur)} · ${tg}${n.cad ? ' · ' + n.cad + ' rpm' : ''}`;
}

function repDur(n) {
  try { return fmt(treeToSteps([n], ftp).total); } catch { return '--'; }
}

const TOOLS = '<span class="tools"><button data-a="up" aria-label="Move up">↑</button><button data-a="down" aria-label="Move down">↓</button>' +
  '<button data-a="dup" aria-label="Duplicate">⧉</button><button data-a="del" aria-label="Delete">✕</button></span>';

function seg(field, value, opts) {
  return `<div class="segc">${opts.map(([v, l]) =>
    `<button data-a="set" data-f="${field}" data-v="${v}" class="${String(value) === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}

function stepForm(n) {
  const m = Math.floor(n.dur / 60), s = n.dur % 60;
  const unitL = n.unit === '%' ? '% FTP' : 'W';
  return `<div class="form">
    ${seg('kind', n.kind, Object.entries(KINDS).map(([k, v]) => [k, v[0]]))}
    <div class="frow"><span>Duration</span><input data-f="min" type="number" inputmode="numeric" min="0" value="${m}"><span>min</span>
      <input data-f="sec" type="number" inputmode="numeric" min="0" max="59" value="${s}"><span>s</span></div>
    ${seg('mode', n.ramp ? 'ramp' : 'steady', [['steady', 'Steady'], ['ramp', 'Ramp']])}
    ${seg('unit', n.unit, [['W', 'Watts'], ['%', '% FTP']])}
    <div class="frow"><span>${n.ramp ? 'From' : 'Power'}</span><input data-f="p0" type="number" inputmode="numeric" value="${n.p0}"><span>${unitL}</span></div>
    ${n.ramp ? `<div class="frow"><span>To</span><input data-f="p1" type="number" inputmode="numeric" value="${n.p1}"><span>${unitL}</span></div>` : ''}
    <div class="frow"><span>Cadence</span><input data-f="cad" type="number" inputmode="numeric" placeholder="any" value="${n.cad || ''}"><span>rpm</span></div>
    <button class="b done" data-a="toggle">Done</button>
  </div>`;
}

function renderNodes(arr, prefix, depth) {
  return arr.map((n, i) => {
    const p = prefix === '' ? String(i) : prefix + '.' + i;
    if (n.t === 'rep') {
      return `<div class="rep" data-p="${p}">
        <div class="rephd"><b>Repeat</b>
          <button data-a="nminus" aria-label="Fewer">−</button><span class="cnt">${n.n}×</span><button data-a="nplus" aria-label="More">+</button>
          <span class="mu">${repDur(n)}</span>${TOOLS}</div>
        <div class="repbody">${renderNodes(n.items, p, depth + 1)}
          <div class="addrow"><button class="b" data-a="addstep">+ Step</button>${depth < 2 ? '<button class="b" data-a="addrep">+ Repeat</button>' : ''}</div>
        </div></div>`;
    }
    const k = KINDS[n.kind] || KINDS.work, open = openPath === p;
    return `<div class="st${open ? ' open' : ''}" data-p="${p}" style="border-left-color:${k[1]}">
      <div class="sthd" data-a="toggle"><div class="stx"><div class="kind" style="color:${k[1]}">${k[0]}</div>
        <div class="sum">${stepSummary(n)}</div></div>${TOOLS}</div>
      ${open ? stepForm(n) : ''}</div>`;
  }).join('');
}

function renderEditor() {
  $('#edTree').innerHTML = renderNodes(ed.tree, '', 0) ||
    '<div class="help" style="padding:12px 0">No steps yet. Add a step or a repeat.</div>';
  previewEditor();
}

function previewEditor() {
  try {
    const wk = treeToSteps(ed.tree, ftp);
    const s = workoutStats(wk);
    $('#edErr').textContent = '';
    $('#edStats').textContent = `${fmt(s.total)} · avg ${Math.round(s.avg)} W · ${Math.round(s.kj)} kJ`;
    drawChart($('#cvEd'), wk, null, null);
    return true;
  } catch (e) {
    $('#edErr').textContent = e.message; $('#edStats').textContent = '';
    const { g, w, h } = sizeCanvas($('#cvEd')); g.clearRect(0, 0, w, h);
    return false;
  }
}

function openEditor(i) {
  editIdx = i;
  ed = i >= 0 ? clone(workouts[i]) : { name: '', tree: [newStep('warm'), newRepeat(), newStep('cool')] };
  openPath = null;
  $('#edTitle').textContent = i >= 0 ? 'Edit workout' : 'New workout';
  $('#edName').value = ed.name;
  $('#workouts').classList.add('editing');
  $('#editor').hidden = false;
  renderEditor();
  renderList();
  window.scrollTo(0, 0);
}

function closeEditor() {
  ed = null; editIdx = -1;
  $('#editor').hidden = true;
  $('#workouts').classList.remove('editing');
  renderList();
}

function saveEditor() {
  if (!previewEditor()) { alert($('#edErr').textContent); return null; }
  const w = { name: $('#edName').value.trim() || 'Untitled', tree: clone(ed.tree) };
  if (editIdx >= 0) workouts[editIdx] = w; else { workouts.push(w); editIdx = workouts.length - 1; }
  saveWorkouts();
  return w;
}

function edClick(e) {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const host = b.closest('[data-p]');
  const p = host ? host.dataset.p : null;
  const a = b.dataset.a;
  const { arr, i, n } = p != null ? nodeAt(p) : {};
  switch (a) {
    case 'toggle': openPath = openPath === p ? null : p; break;
    case 'up': if (i > 0) { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; openPath = null; } break;
    case 'down': if (i < arr.length - 1) { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; openPath = null; } break;
    case 'dup': arr.splice(i + 1, 0, clone(n)); openPath = null; break;
    case 'del':
      if (n.t === 'rep' && !confirm('Delete this repeat and its steps?')) return;
      arr.splice(i, 1); openPath = null; break;
    case 'nplus': n.n = Math.min(50, n.n + 1); break;
    case 'nminus': n.n = Math.max(1, n.n - 1); break;
    case 'addstep': n.items.push(newStep('work')); openPath = p + '.' + (n.items.length - 1); break;
    case 'addrep': n.items.push(newRepeat()); openPath = null; break;
    case 'set': {
      const f = b.dataset.f, v = b.dataset.v;
      if (f === 'kind') n.kind = v;
      if (f === 'mode') {
        n.ramp = v === 'ramp';
        if (n.ramp && +n.p1 === +n.p0) n.p1 = +n.p0 + (n.unit === '%' ? 20 : 50);
      }
      if (f === 'unit' && n.unit !== v) {
        const cv = x => (v === '%' ? Math.round(x / ftp * 100) : Math.round(x * ftp / 100));
        n.p0 = cv(+n.p0); n.p1 = cv(+n.p1); n.unit = v;
      }
      break;
    }
    default: return;
  }
  renderEditor();
}

function edInput(e) {
  const inp = e.target, f = inp.dataset.f;
  if (!f) return;
  const host = inp.closest('[data-p]');
  const { n } = nodeAt(host.dataset.p);
  if (f === 'min' || f === 'sec') {
    const form = inp.closest('.form');
    const m = Math.max(0, +form.querySelector('[data-f=min]').value || 0);
    const s = Math.max(0, +form.querySelector('[data-f=sec]').value || 0);
    n.dur = Math.round(m * 60 + s);
  } else if (f === 'p0' || f === 'p1') {
    n[f] = Math.max(0, +inp.value || 0);
    if (!n.ramp) n.p1 = n.p0;                 // keep hidden "to" in sync
  }
  else if (f === 'cad') n.cad = +inp.value > 0 ? Math.round(+inp.value) : null;
  host.querySelector('.sum').textContent = stepSummary(n);
  // refresh repeat durations shown in headers
  document.querySelectorAll('#edTree .rep').forEach(r => {
    r.querySelector(':scope > .rephd .mu').textContent = repDur(nodeAt(r.dataset.p).n);
  });
  previewEditor();
}

// ---------- settings / export ----------
// best average power over a window of n seconds (samples are 1 s)
function bestAvg(s, n) {
  if (s.length < n) return null;
  let sum = 0, best = 0;
  for (let i = 0; i < s.length; i++) {
    sum += s[i].p || 0;
    if (i >= n) sum -= s[i - n].p || 0;
    if (i >= n - 1) best = Math.max(best, sum / n);
  }
  return Math.round(best);
}

function renderLast() {
  const lr = store.get('lastRide', null);
  if (!lr) { $('#lastName').textContent = 'None yet'; $('#lastStats').innerHTML = ''; return; }
  const s = lr.samples, ps = s.filter(x => x.p != null).map(x => x.p), hs = s.filter(x => x.hr).map(x => x.hr);
  const avg = a => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
  const ap = avg(ps), b20 = bestAvg(s, 1200);
  const kj = Math.round(ps.reduce((a, b) => a + b, 0) / 1000);
  $('#lastName').textContent = `${lr.name} · ${new Date(s[0].ts).toLocaleString()}`;
  const items = [
    ['Time', fmt(s.length)], ['Avg power', ap != null ? ap + ' W' : '--'],
    ['Avg W/kg', weight && ap != null ? (ap / weight).toFixed(2) : '--'], ['Avg HR', avg(hs) ?? '--'],
    ['Work', kj + ' kJ'], ['Best 1 min', (bestAvg(s, 60) ?? '--') + ' W'], ['Best 5 min', (bestAvg(s, 300) ?? '--') + ' W'],
    ['Best 20 min', b20 != null ? b20 + ' W' : '--'],
  ];
  if (b20 != null) items.push(['FTP est. (95% 20 min)', Math.round(b20 * .95) + ' W']);
  $('#lastStats').innerHTML = items.map(([k, v]) => `<div><b>${esc(v)}</b>${esc(k)}</div>`).join('');
}

function exportTCX() {
  const lr = store.get('lastRide', null);
  if (!lr) return alert('No ride recorded yet');
  const s = lr.samples, iso = ts => new Date(ts).toISOString();
  const hs = s.filter(x => x.hr).map(x => x.hr);
  const kj = Math.round(s.reduce((a, x) => a + (x.p || 0), 0) / 1000);
  const dist = s.length && s[s.length - 1].d ? s[s.length - 1].d : 0;
  const pts = s.map(x => '<Trackpoint><Time>' + iso(x.ts) + '</Time>' +
    (x.d != null ? '<DistanceMeters>' + x.d + '</DistanceMeters>' : '') +
    (x.hr ? '<HeartRateBpm><Value>' + x.hr + '</Value></HeartRateBpm>' : '') +
    (x.c != null ? '<Cadence>' + Math.round(x.c) + '</Cadence>' : '') +
    (x.p != null ? '<Extensions><ns3:TPX><ns3:Watts>' + x.p + '</ns3:Watts></ns3:TPX></Extensions>' : '') +
    '</Trackpoint>').join('\n');
  const hrStats = hs.length
    ? `<AverageHeartRateBpm><Value>${Math.round(hs.reduce((a, b) => a + b) / hs.length)}</Value></AverageHeartRateBpm>` +
      `<MaximumHeartRateBpm><Value>${Math.max(...hs)}</Value></MaximumHeartRateBpm>` : '';
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="Biking"><Id>${iso(s[0].ts)}</Id>
<Lap StartTime="${iso(s[0].ts)}"><TotalTimeSeconds>${s.length}</TotalTimeSeconds><DistanceMeters>${dist}</DistanceMeters>
<Calories>${kj}</Calories>${hrStats}<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod>
<Track>
${pts}
</Track></Lap><Notes>${lr.name.replace(/[<&>]/g, '')}</Notes></Activity></Activities></TrainingCenterDatabase>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([xml], { type: 'application/vnd.garmin.tcx+xml' }));
  a.download = 'ride_' + iso(s[0].ts).slice(0, 16).replace(/[:T]/g, '-') + '.tcx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}


// ---------- World mode (3D routes, ghosts) ----------
let WMOD = null, WORLD = null, WROUTE = null, WSEL = null, prevMode = 'gears', wInit = false, wFilter = 'all';
const GHOST_COLORS = ['#60A5FA', '#A78BFA', '#2DD4BF', '#F472B6', '#FACC15'];
const WSET = Object.assign({ ghosts: [70, 80], adapt: 50, difficulty: 100, quality: matchMedia('(pointer: coarse)').matches ? 'medium' : 'high', demo: false, demoW: 200, sel: 0,
  tod: 'auto', weather: 'auto', auto: true, fps: false, mode: 'free', wk: 0, ghostT: false }, store.get('wset', {}));
const saveW = () => store.set('wset', WSET);
const routeCache = new Map();
const QHELP = { low: 'Older phones. Short view, no grass.', medium: 'Phone default. Grass, far forests, ~4 km view.', high: 'Shadows, ~6 km view. Fast phones, tablets and PCs.', ultra: 'PC only: glow (bloom), sharp long shadows, ~8 km view, dense grass, more trees.' };

async function wmod() {
  if (!WMOD) { const [r, w] = await Promise.all([import('./routes.js'), import('./world.js')]); WMOD = Object.assign({}, r, w); }
  return WMOD;
}
function cachedRoute(def) {
  const key = JSON.stringify(def);
  if (!routeCache.has(key)) routeCache.set(key, WMOD.buildRoute(def));
  return routeCache.get(key);
}
// segmented buttons: data-v values
function bindSeg(sel, get, set) {
  const el = $(sel);
  const upd = () => [...el.children].forEach(b => b.classList.toggle('on', b.dataset.v === String(get())));
  el.onclick = e => { const b = e.target.closest('button'); if (!b) return; set(b.dataset.v); upd(); };
  upd(); return upd;
}
// rough ride time at a given power, from the route's gradient
function estTime(R, P) {
  const m = (weight || 75) + 9; let t = 0;
  for (let i = 0; i < R.N - 25; i += 25) {
    const g = R.G[i] / 100;
    let lo = 0.5, hi = 25;
    for (let k = 0; k < 24; k++) { const v = (lo + hi) / 2, th = Math.atan(g); const p = ((0.004 * m * 9.81 * Math.cos(th) + m * 9.81 * Math.sin(th)) * v + 0.5 * 1.2 * 0.32 * v ** 3) / 0.975; p > P ? hi = v : lo = v; }
    t += 25 * R.ds / Math.min(22, (lo + hi) / 2);
  }
  return t;
}

async function initWorldTab() {
  if (wInit) { drawSel(); return; }
  wInit = true;
  await wmod();
  const B = WMOD.BIOMES;
  $('#rBiome').innerHTML = '<option value="any">Any</option>' + Object.entries(B).map(([k, b]) => `<option value="${k}">${b.name}</option>`).join('');
  const used = [...new Set(WMOD.PRESETS.map(p => p.biome))];
  $('#wFilter').innerHTML = ['all', ...used].map(k => `<button data-f="${k}" class="${k === wFilter ? 'on' : ''}">${k === 'all' ? 'All routes' : `<i style="background:${B[k].chip}"></i>${B[k].name}`}</button>`).join('');
  $('#wFilter').onclick = e => { const b = e.target.closest('button'); if (!b) return; wFilter = b.dataset.f; [...$('#wFilter').children].forEach(x => x.classList.toggle('on', x === b)); renderRoutes(); };
  WSEL = WSET.custom || WMOD.PRESETS[Math.min(WSET.sel, WMOD.PRESETS.length - 1)];
  renderRoutes(); renderGhosts(); wireWorldForm(); drawSel();
}

function renderRoutes() {
  const box = $('#wRoutes'), B = WMOD.BIOMES;
  box.innerHTML = '';
  const list = WMOD.PRESETS.map((p, i) => [p, i]).filter(([p]) => wFilter === 'all' || p.biome === wFilter);
  let k = 0;
  const step = () => {
    // build a few routes per frame so the page stays responsive
    const t0 = performance.now();
    while (k < list.length && performance.now() - t0 < 30) {
      const [p, i] = list[k++], R = cachedRoute(p), b = B[p.biome];
      const el = document.createElement('button');
      el.className = 'rcard' + (WSEL === p ? ' sel' : '');
      el.style.setProperty('--bc', b.chip);
      el.innerHTML = `<div class="rtop"></div><div class="rbody"><span class="rn"></span><span class="ri"><span class="bchip"><i style="background:${b.chip}"></i>${b.name}</span>` +
        `<span>${U.d(R.length)} ${U.du()}</span><span>+${U.e(R.gain)} ${U.eu()}</span>${R.tunnels.length ? `<span>${R.tunnels.length} tunnel${R.tunnels.length > 1 ? 's' : ''}</span>` : ''}</span></div><canvas></canvas>`;
      el.querySelector('.rn').textContent = p.name;
      el.onclick = () => { WSEL = p; WSET.sel = i; WSET.custom = null; saveW(); [...box.children].forEach(c => c.classList.toggle('sel', c === el)); drawSel(); if (innerWidth < 1100) $('#wSel').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      box.appendChild(el);
      WMOD.drawProfile(el.querySelector('canvas'), R, null, [], { pad: 2 });
    }
    if (k < list.length) requestAnimationFrame(step);
  };
  step();
}

function drawSel() {
  if (!WMOD || !WSEL) return;
  const R = cachedRoute(WSEL), B = R.biome, F = R.F;
  $('#wSelBiome').innerHTML = `<span class="bchip"><i style="background:${B.chip}"></i>${B.name}${R.gpx ? ' · GPX' : ''}${R.gravel ? ' · gravel' : ''}</span>`;
  $('#wSelName').textContent = R.name;
  const tiles = [['Distance', `${U.d(R.length)} ${U.du()}`], ['Climbing', `+${U.e(R.gain)} ${U.eu()}`], ['Max grade', `${R.maxGrade.toFixed(1)}%`], ['@ 70% FTP', fmt(estTime(R, ftp * 0.7))]];
  $('#wTiles').innerHTML = tiles.map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('');
  const tags = [];
  if (F) {
    if (F.villages.length) tags.push('🏘️ ' + F.villages.map(v => v.name).join(', '));
    const br = F.bridges.filter(b => b.kind === 'river').length, vi = F.bridges.filter(b => b.kind === 'gorge').length;
    if (R.tunnels.length) tags.push(`🚇 ${R.tunnels.length} tunnel${R.tunnels.length > 1 ? 's' : ''}`);
    if (br) tags.push(br === 1 ? '🌉 river bridge' : `🌉 ${br} river bridges`); if (vi) tags.push('🏞️ gorge viaduct');
    if (F.lakes.length) tags.push(F.lakes.length === 1 ? (F.frozen ? '🧊 frozen lake' : '💧 lake') : `💧 ${F.lakes.length} lakes`);
    if (F.turbines.length) tags.push('🌬️ wind farm'); if (F.lighthouse) tags.push('🗼 lighthouse'); if (F.boats.length) tags.push('⛵ boats');
    if (F.animals) tags.push(F.animals === 'cow' ? '🐄 cows' : '🐑 sheep'); if (F.summits.length) tags.push(F.summits.length === 1 ? '⛰️ summit' : `⛰️ ${F.summits.length} summits`);
  }
  $('#wFeat').innerHTML = tags.map(t => `<span>${t.replace(/[<&]/g, '')}</span>`).join('');
  updGoSub();
  requestAnimationFrame(() => { WMOD.drawMap($('#wMap'), R); WMOD.drawProfile($('#wProf'), R, null, [], { pad: 4 }); });
}
function updGoSub() {
  if (!WSEL || !WMOD) return;
  const R = cachedRoute(WSEL), w = workouts[WSET.wk];
  $('#wGoSub').textContent = `${R.name} · ${U.d(R.length)} ${U.du()}` + (WSET.mode === 'workout' && w ? ` · workout: ${w.name}` : ' · free ride') + (WSET.ghosts.length ? ` · ${WSET.ghosts.length} ghost${WSET.ghosts.length > 1 ? 's' : ''}` : '');
}

function renderGhosts() {
  const pctOf = WSET.mode === 'workout' && WSET.ghostT ? 'target' : 'FTP';
  $('#gCount').innerHTML = [0, 1, 2, 3, 4, 5].map(n => `<button data-n="${n}" class="${WSET.ghosts.length === n ? 'on' : ''}">${n}</button>`).join('');
  $('#gRows').innerHTML = WSET.ghosts.map((p, k) => `<div class="grow" style="--gc:${GHOST_COLORS[k]}"><i style="background:${GHOST_COLORS[k]}"></i><span>Ghost ${k + 1}</span>` +
    `<input type="range" min="40" max="140" step="5" value="${p}" data-k="${k}" aria-label="Ghost ${k + 1} tempo"><b>${p}%${pctOf === 'FTP' ? ' · ' + Math.round(p / 100 * ftp) + ' W' : ' of target'}</b></div>`).join('');
  updGoSub();
}
function renderWkPick() {
  $('#wWk').innerHTML = workouts.map((w, i) => { let d = ''; try { d = ' · ' + fmt(treeToSteps(w.tree, ftp).total); } catch {} return `<option value="${i}">${esc(w.name)}${d}</option>`; }).join('');
  WSET.wk = Math.min(WSET.wk, Math.max(0, workouts.length - 1));
  $('#wWk').value = WSET.wk;
  $('#wWkBox').classList.toggle('on', WSET.mode === 'workout');
  $('#wDiffRow').firstChild.textContent = WSET.mode === 'workout' ? 'Gradient feel (free-ride parts) ' : 'Gradient feel ';
  const w = workouts[WSET.wk];
  if (WSET.mode === 'workout' && w) requestAnimationFrame(() => { try { drawChart($('#wWkCv'), treeToSteps(w.tree, ftp), 0, [], true); } catch {} });
  updGoSub();
}

function wireWorldForm() {
  $('#gCount').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const n = +b.dataset.n;
    while (WSET.ghosts.length < n) WSET.ghosts.push(WSET.ghosts[WSET.ghosts.length - 1] || 75);
    WSET.ghosts.length = n; saveW(); renderGhosts();
  };
  $('#gRows').oninput = e => {
    const k = e.target.dataset.k; if (k == null) return;
    WSET.ghosts[k] = +e.target.value; saveW();
    const t = WSET.mode === 'workout' && WSET.ghostT;
    e.target.nextElementSibling.textContent = `${e.target.value}%` + (t ? ' of target' : ` · ${Math.round(e.target.value / 100 * ftp)} W`);
  };
  document.querySelectorAll('[data-gp]').forEach(b => b.onclick = () => {
    const n = Math.max(1, WSET.ghosts.length), t = b.dataset.gp;
    WSET.ghosts = Array.from({ length: n }, (_, k) => t === 'easy' ? 65 : t === 'tempo' ? 80 : t === 'thr' ? 95 : Math.round((65 + (n > 1 ? k * 40 / (n - 1) : 20)) / 5) * 5);
    saveW(); renderGhosts();
  });
  const bindRange = (id, key, fmtV) => { const el = $(id), out = $(id + 'V'); el.value = WSET[key]; out.textContent = fmtV(WSET[key]); el.oninput = () => { WSET[key] = +el.value; out.textContent = fmtV(+el.value); saveW(); }; };
  bindRange('#gAdapt', 'adapt', v => v + '%');
  bindRange('#wDiff', 'difficulty', v => v + '%');
  bindSeg('#wQual', () => WSET.quality, v => { WSET.quality = v; saveW(); $('#wQualHelp').textContent = QHELP[v]; });
  $('#wQualHelp').textContent = QHELP[WSET.quality] || '';
  bindSeg('#wTod', () => WSET.tod, v => { WSET.tod = v; saveW(); });
  bindSeg('#wWeather', () => WSET.weather, v => { WSET.weather = v; saveW(); });
  bindSeg('#wMode', () => WSET.mode, v => { WSET.mode = v; saveW(); renderWkPick(); renderGhosts(); });
  $('#wWk').onchange = () => { WSET.wk = +$('#wWk').value; saveW(); renderWkPick(); };
  $('#wGhostT').checked = WSET.ghostT; $('#wGhostT').onchange = () => { WSET.ghostT = $('#wGhostT').checked; saveW(); renderGhosts(); };
  renderWkPick();
  $('#wDemo').checked = WSET.demo; $('#wDemo').onchange = () => { WSET.demo = $('#wDemo').checked; saveW(); };
  for (const [id, key] of [['#wAuto', 'auto'], ['#wFps', 'fps']]) { $(id).checked = WSET[key]; $(id).onchange = () => { WSET[key] = $(id).checked; saveW(); }; }
  $('#rGpx').onclick = () => $('#rGpxFile').click();
  $('#rGpxFile').onchange = async () => {
    const f = $('#rGpxFile').files[0]; if (!f) return;
    try {
      const def = WMOD.gpxToDef(await f.text(), { biome: $('#rBiome').value, name: f.name.replace(/\.gpx$/i, '') });
      WSEL = def; WSET.custom = def;
      try { saveW(); } catch { WSET.custom = null; }
      [...$('#wRoutes').children].forEach(c => c.classList.remove('sel'));
      $('#rGpxMsg').textContent = `Loaded ${def.name}: ${U.d(def.km * 1000)} ${U.du()}.`;
      drawSel();
      $('#wSel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e) { $('#rGpxMsg').textContent = 'Could not read GPX: ' + e.message; }
    $('#rGpxFile').value = '';
  };
  $('#hMap').onclick = () => { WMOD.cycleMapZoom($('#hMap')); };
  $('#wDemoW').value = WSET.demoW; $('#wDemoW').onchange = () => { WSET.demoW = Math.max(50, Math.min(600, +$('#wDemoW').value || 200)); saveW(); };
  const kmLbl = () => { const km = +$('#rKm').value; $('#rKmV').textContent = IMP() ? `${(km / 1.609344).toFixed(1)} mi` : `${km} km`; };
  $('#rKm').oninput = kmLbl; kmLbl();
  $('#rDice').onclick = () => { $('#rSeed').value = (Math.random() * 1e6) | 0; };
  $('#rGen').onclick = () => {
    const def = WMOD.randomDef({
      biome: $('#rBiome').value, profile: $('#rProfile').value, km: +$('#rKm').value, seed: +$('#rSeed').value || undefined,
      tunnels: $('#rTun').checked ? 2 : 0, switchbacks: $('#rSw').checked, gravel: $('#rGravel').checked,
    });
    WSEL = def; WSET.custom = def; saveW();
    [...$('#wRoutes').children].forEach(c => c.classList.remove('sel'));
    drawSel();
    $('#wSel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  $('#wGo').onclick = startWorld;
  $('#hStart').onclick = start;
  $('#hExit').onclick = exitWorld;
  $('#hView').onclick = () => WORLD && WORLD.cycleView();
  $('#hGearDn').onclick = () => worldShift(-1); $('#hGearUp').onclick = () => worldShift(1);
}

let wClimb = 0, wLastE = null, wLastDraw = 0;
async function startWorld() {
  await wmod();
  if (R.running && !confirm('A ride is in progress. End it and start this route?')) return;
  if (R.running) finish(false);
  document.body.classList.add('wfull');
  $('#wSetup').hidden = true; $('#wRide').hidden = false; $('#hLoad').hidden = false; $('#hLoad').style.display = ''; $('#hFin').hidden = true;
  await new Promise(r => setTimeout(r, 30));
  WROUTE = cachedRoute(WSEL);
  // workout or free ride
  const w = WSET.mode === 'workout' ? workouts[WSET.wk] : null;
  R.wk = null; R.tree = null; R.wkDone = false; R.intensity = 100;
  if (w) { try { R.wk = treeToSteps(w.tree, ftp); R.tree = w.tree; } catch (e) { alert(e.message); } }
  document.body.classList.toggle('wwork', !!R.wk);
  prevMode = MODE === 'world' ? prevMode : MODE;
  MODE = 'world'; T.lastSent = null; resetSoft();
  if (T.ok) cpWrite([0x07]).catch(() => {});
  try {
    WORLD = new WMOD.World($('#wCanvas'), WROUTE, {
      quality: WSET.quality, ftp, weight: weight || 75, difficulty: WSET.difficulty, adapt: WSET.adapt / 100,
      tod: resolveTod(), weather: resolveWeather(WROUTE), autoQuality: WSET.auto, imperial: IMP(),
      ghosts: WSET.ghosts.map((p, k) => ({ pct: p, color: GHOST_COLORS[k], name: 'Ghost ' + (k + 1) })),
      getInput: () => {
        const p = fresh(live.power, live.dataAt), c = fresh(live.cad, live.dataAt);
        if (p == null && WSET.demo) return { power: R.wk && !R.wkDone ? targetNow() : WSET.demoW, cadence: 88 };
        return { power: p, cadence: c };
      },
      getTarget: () => (WSET.ghostT && R.wk && !R.wkDone ? targetNow() : null),
      isRunning: () => R.running && !R.paused,
      onFinish: worldFinished,
    });
  } catch (e) {
    alert('Could not start 3D: ' + e.message); exitWorld(true); return;
  }
  WORLD.start();
  R.name = w && R.wk ? `${w.name} · ${WROUTE.name}` : WROUTE.name; R.t = 0; R.samples = [];
  wClimb = 0; wLastE = null; wLastDraw = 0;
  $('#hLoad').style.display = 'none';
  $('#hRoute').textContent = R.name;
  $('#hSpdU').textContent = U.vu();
  $('#hWk').classList.toggle('on', !!R.wk);
  const noData = !T.ok && !WSET.demo;
  showHudMsg(noData ? 'No trainer connected. Turn on "Preview without trainer" to ride with set watts, or connect the Kickr.' : R.wk ? `Workout: ${w.name}. Press Start (or Space)` : 'Press Start (or Space) to roll out', noData ? 6000 : 3000);
}

function resolveTod() {
  if (WSET.tod !== 'auto') return WSET.tod;
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  return h >= 5 && h < 9 ? 'morning' : h >= 9 && h < 17 ? 'day' : h >= 17 && h < 20.5 ? 'evening' : 'night';
}
function resolveWeather(R) {
  if (WSET.weather !== 'auto') return WSET.weather;
  const id = R.biome.id, r = (R.def.seed * 9301 + 49297) % 233280 / 233280;
  if (id === 'winter') return r < 0.6 ? 'snow' : 'clear';
  if (['spruce', 'lakeside', 'alpine'].includes(id)) return r < 0.12 ? 'fog' : r < 0.3 ? 'cloudy' : 'clear';
  if (['leaf', 'autumn', 'gravel', 'farmland'].includes(id)) return r < 0.12 ? 'rain' : r < 0.3 ? 'cloudy' : 'clear';
  return 'clear';
}

let hudMsgT = 0;
function showHudMsg(text, ms = 2500) {
  const el = $('#hMsg'); if (!el) return; el.textContent = text; el.style.display = 'block';
  clearTimeout(hudMsgT); hudMsgT = setTimeout(() => { el.style.display = 'none'; }, ms);
}

function worldFinished() {
  const st = WORLD.state(), me = st.riders.find(r => r.me);
  finish(false);
  const ahead = st.riders.filter(r => !r.me && r.s >= me.s).length;
  const ps = R.samples.filter(x => x.p != null).map(x => x.p), ap = ps.length ? Math.round(ps.reduce((a, b) => a + b, 0) / ps.length) : 0;
  const el = $('#hFin');
  el.innerHTML = `<h3>Finished! 🏁</h3><div class="stat"><div><b>${fmt(R.t)}</b>Time</div><div><b>${ap} W</b>Avg power</div><div><b>${U.v(WROUTE.length / Math.max(1, R.t))} ${U.vu()}</b>Avg speed</div>` +
    `<div><b>${U.e(wClimb)} ${U.eu()}</b>Climbed</div><div><b>${ahead + 1} / ${st.riders.length}</b>Place</div></div><div class="row"><button class="b" id="finAgain">Ride again</button><button class="b p" id="finExit">Back to routes</button></div>`;
  el.hidden = false;
  $('#finAgain').onclick = () => { exitWorld(true); startWorld(); };
  $('#finExit').onclick = () => exitWorld(true);
}

function exitWorld(force) {
  if (!force && R.running && !confirm('End this ride?')) return;
  if (R.running) finish(false);
  if (WORLD) { WORLD.dispose(); WORLD = null; }
  MODE = prevMode || 'gears'; G.cda = 1; G.grade = 0; T.lastSent = null;
  R.wk = null; R.tree = null; R.wkDone = false; R.name = 'Free ride'; R.intensity = 100;
  if (T.ok && MODE === 'erg') cpWrite([0x08, 0x01]).catch(() => {});
  document.body.classList.remove('wfull', 'wwork');
  $('#wRide').hidden = true; $('#wSetup').hidden = false;
  showTab('world');
}

function worldHud(st, raw) {
  const me = st.riders.find(r => r.me);
  if (wLastE != null && R.running && st.elev > wLastE) wClimb += st.elev - wLastE;
  wLastE = st.elev;
  const p3 = power3s(), cad = fresh(live.cad, live.dataAt), hr = fresh(live.hr, live.hrAt);
  const erg = R.wk && !R.wkDone, demo = p3 == null && WSET.demo, dw = erg ? raw : WSET.demoW;
  setTxt('#hPow', demo ? String(dw) : p3 == null ? '--' : String(Math.round(p3)));
  setTxt('#hWkg', weight && (p3 || demo) ? ((demo ? dw : p3) / weight).toFixed(2) + ' W/kg' : demo ? 'preview' : '');
  setTxt('#hCad', cad == null ? (demo ? '88' : '--') : String(Math.round(cad)));
  setTxt('#hHR', hr == null ? '--' : String(hr));
  setTxt('#hDist', U.d(Math.max(0, st.s - 6), 2) + ' ' + U.du());
  setTxt('#hTime', fmt(R.t));
  setTxt('#hClimb', U.e(wClimb) + ' ' + U.eu());
  setTxt('#hSpd', U.v(st.v));
  setTxt('#hLeft', U.d(WROUTE.length - st.s) + ' ' + U.du());
  const g = st.gradeEff;
  setTxt('#hGrade', (g >= 0 ? '' : '−') + Math.abs(g).toFixed(1) + '%');
  $('#hGrade').style.color = g < 3 ? '#34D399' : g < 6 ? '#FACC15' : g < 9 ? '#FB923C' : '#F87171';
  document.body.classList.toggle('wwork', !!erg);
  setTxt('#hGearL', erg ? 'Intensity' : 'Gear');
  setTxt('#hGear', erg ? R.intensity + '%' : String(G.gear + 1));
  $('#hWk').classList.toggle('on', !!erg);
  if (erg) {
    const k = stepAt(R.t), s = R.wk.steps[Math.max(0, k)], n = R.wk.steps.length;
    setTxt('#hWkT', raw + ' W');
    setTxt('#hWkStep', R.softMsg || `${(KINDS[s.kind] || ['Step'])[0]} · ${Math.max(0, k) + 1}/${n}`);
    setTxt('#hWkLeft', `${fmt(Math.max(0, s.start + s.dur - R.t))} left · total ${fmt(Math.max(0, R.wk.total - R.t))}`);
  }
  const fe = $('#hFps');
  if (WSET.fps) { fe.style.display = 'block'; fe.textContent = `${Math.round(st.fps)} fps${st.level ? ' · auto −' + st.level : ''}`; } else fe.style.display = 'none';
  const lab = !R.running ? 'Start' : R.paused ? 'Resume' : 'Pause';
  if ($('#hStart').textContent !== lab) $('#hStart').textContent = lab;
  const dr = $('#hDraft');
  if (st.draft > 0.04) { dr.style.display = 'block'; dr.textContent = `Drafting · air drag −${Math.round(st.draft * 100)}%`; } else dr.style.display = 'none';
  const now = performance.now();
  if (now - wLastDraw > 400) {
    wLastDraw = now;
    const list = [...st.riders].sort((a, b) => b.s - a.s);
    $('#hRiders').innerHTML = list.map(r => {
      const gap = r.s - me.s, gt = r.me ? '' : (gap >= 0 ? '+' : '−') + Math.abs(Math.round(IMP() ? gap * 3.28084 : gap)) + (IMP() ? ' ft' : ' m');
      return `<div class="hr${r.me ? ' me' : ''}"><i style="background:${r.color}"></i><span>${r.me ? 'You' : r.name}${r.draft > 0.04 ? ' <span class="dr">draft</span>' : ''}</span>` +
        `<em>${gt}</em><em>${weight ? (r.P / weight).toFixed(1) : Math.round(r.P)}${weight ? '' : ' W'}</em></div>`;
    }).join('');
    const others = st.riders.filter(r => !r.me);
    WMOD.drawMap($('#hMap'), WROUTE, me.s, others, true);
    WMOD.drawProfile($('#hProf'), WROUTE, me.s, others, { pad: 4, top: 16 });
    if (erg) drawChart($('#hWkCv'), R.wk, R.t, R.samples, true);
  }
}

// ---------- display settings ----------
function applyDisplay() {
  globalThis.ERG_UNITS = UNITS;
  document.querySelectorAll('.uSpd').forEach(e => { e.textContent = U.vu(); });
  setHH();
  if (wInit && WMOD) { renderRoutes(); drawSel(); $('#rKm').oninput && $('#rKm').oninput(); }
  showGearCfg();
  lastChart = 0;
}
bindSeg('#sUnits', () => UNITS, v => { UNITS = v; store.set('units', v); applyDisplay(); });
bindSeg('#sText', () => TS, v => { TS = +v; store.set('ts', TS); applyTS(); applyDisplay(); });

// ---------- wiring ----------
function showTab(id) {
  document.querySelectorAll('section').forEach(s => s.classList.toggle('act', s.id === id));
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('act', b.dataset.tab === id));
  lastChart = 0;
  if (id === 'workouts') renderList();
  if (id === 'world') initWorldTab();
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

$('#chipTrainer').onclick = connectTrainer;
$('#chipHR').onclick = connectHR;
$('#chipClick').onclick = () => connectClick(false);
// Zwift Ride settings
$('#btnRide').onclick = () => connectClick(true);
bindSeg('#rdLayout', () => RCFG.layout, v => { RCFG.layout = v; store.set('ridecfg', RCFG); });
bindSeg('#rdStep', () => RCFG.step, v => { RCFG.step = +v; store.set('ridecfg', RCFG); });
for (const k of ['repeat', 'paddles', 'dpad']) { const el = $('#rd_' + k); el.checked = RCFG[k]; el.onchange = () => { RCFG[k] = el.checked; store.set('ridecfg', RCFG); }; }
$('#btnStart').onclick = start;
$('#btnStop').onclick = () => finish(true);
$('#btnSkip').onclick = skip;
$('#btnIntUp').onclick = () => { R.intensity = Math.min(150, R.intensity + 5); };
$('#btnIntDn').onclick = () => { R.intensity = Math.max(50, R.intensity - 5); };
const man = d => { R.manualW = Math.max(0, Math.min(1500, R.manualW + d)); store.set('manualW', R.manualW); };
$('#btnManUp10').onclick = () => man(10); $('#btnManDn10').onclick = () => man(-10);

$('#btnFree').onclick = () => loadWorkout(null);
$('#btnNew').onclick = () => openEditor(-1);
$('#btnImport').onclick = () => $('#fileZwo').click();
$('#fileZwo').onchange = async e => {
  for (const f of e.target.files) {
    try { workouts.push(zwoToTree(await f.text())); } catch (err) { alert(f.name + ': ' + err.message); }
  }
  saveWorkouts(); renderList(); e.target.value = '';
};
$('#edTree').addEventListener('click', edClick);
$('#edTree').addEventListener('input', edInput);
$('#edAddStep').onclick = () => { ed.tree.push(newStep('work')); openPath = String(ed.tree.length - 1); renderEditor(); };
$('#edAddRep').onclick = () => { ed.tree.push(newRepeat()); openPath = null; renderEditor(); };
$('#edSave').onclick = () => { if (saveEditor()) closeEditor(); };
$('#edRide').onclick = () => { const w = saveEditor(); if (w) { closeEditor(); loadWorkout(w); } };
$('#edCancel').onclick = () => { if (confirm('Discard changes?')) closeEditor(); };

const showFtpWkg = () => { $('#vFtpWkg').textContent = weight ? (ftp / weight).toFixed(2) : '--'; };
$('#inFtp').value = ftp;
$('#inWeight').value = weight ?? '';
$('#inMaxHr').value = maxHr;
showFtpWkg();
$('#btnFtp').onclick = () => {
  const v = +$('#inFtp').value, kgRaw = $('#inWeight').value.trim().replace(',', '.'), kg = +kgRaw;
  if (!(v >= 50 && v <= 600)) return alert('FTP 50–600 W');
  if (kgRaw && !(kg >= 30 && kg <= 200)) return alert('Weight 30–200 kg');
  ftp = v; store.set('ftp', ftp);
  weight = kgRaw ? kg : null; store.set('weight', weight);
  const mh = +$('#inMaxHr').value;
  if (mh >= 120 && mh <= 230) { maxHr = mh; store.set('maxhr', maxHr); }
  if (R.tree && !R.running) { try { R.wk = treeToSteps(R.tree, ftp); } catch {} }
  showFtpWkg(); renderLast();
  toast('Saved');
};
$('#btnTcx').onclick = exportTCX;

$('#sOn').checked = SOFT.on; $('#sSteps').checked = SOFT.steps;
$('#sCad').value = SOFT.cad; $('#sRate').value = SOFT.rate; $('#sFloor').value = SOFT.floor;
$('#btnSoft').onclick = () => {
  const cad = +$('#sCad').value, rate = +$('#sRate').value, floor = +$('#sFloor').value;
  if (!(cad >= 30 && cad <= 120) || !(rate >= 1 && rate <= 200) || !(floor >= 0 && floor <= 100))
    return alert('Cadence 30–120, ramp 1–200 W/s, start load 0–100 %');
  SOFT = { on: $('#sOn').checked, steps: $('#sSteps').checked, cad, rate, floor };
  store.set('soft', SOFT);
  alert('Soft start saved');
};

// keyboard shortcuts (PC), only on the Ride tab and not while typing
document.addEventListener('keydown', e => {
  if (WORLD && !e.target.matches('input, textarea, select')) {
    const k = e.key;
    if (k === ' ') start();
    else if (k === 'ArrowLeft' || k === 'ArrowRight') shift(k === 'ArrowRight' ? 1 : -1);
    else if (k === 'v' || k === 'V') WORLD.cycleView();
    else if (k === 'Escape') exitWorld();
    else return;
    e.preventDefault(); return;
  }
  if (!$('#ride').classList.contains('act') || e.target.matches('input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  if (k === ' ') start();
  else if (k === 's' || k === 'S') skip();
  else if (k === 'g' || k === 'G') setMode(MODE === 'gears' ? 'erg' : 'gears');
  else if (MODE === 'gears' && (k === 'ArrowLeft' || k === 'ArrowRight')) shift(k === 'ArrowRight' ? 1 : -1);
  else if (MODE === 'gears' && (k === 'ArrowUp' || k === 'ArrowDown')) setGrade(k === 'ArrowUp' ? 1 : -1);
  else if (k === 'ArrowLeft' || k === 'ArrowRight') {
    const d = k === 'ArrowRight' ? 1 : -1;
    if (R.wk) { R.intensity = Math.max(50, Math.min(150, R.intensity + 5 * d)); toast('Intensity ' + R.intensity + '%'); }
    else { man(5 * d); toast(R.manualW + ' W'); }
  } else if (k === 'ArrowUp' || k === 'ArrowDown') {
    const d = k === 'ArrowUp' ? 1 : -1;
    if (R.wk) { R.intensity = Math.max(50, Math.min(150, R.intensity + 5 * d)); toast('Intensity ' + R.intensity + '%'); }
    else { man(10 * d); toast(R.manualW + ' W'); }
  } else return;
  e.preventDefault();
});

document.querySelectorAll('#modeSeg button').forEach(b => b.onclick = () => setMode(b.dataset.m));
$('#btnClear').onclick = clearGraph;
// gear settings
const ratioTxt = r => r.toFixed(2) + ' (≈' + Math.round(r * 17) + '×17)';
function showGearCfg() {
  $('#gN').value = GCFG.n; $('#gLo').value = GCFG.lo; $('#gHi').value = GCFG.hi; $('#gWheel').value = GCFG.wheel;
  $('#gList').textContent = GEARS.map((r, i) => `${String(i + 1).padStart(2)}: ${r.toFixed(2)}  ${U.v(90 / 60 * r * WHEEL)} ${U.vu()} @90`).join('\n');
}
showGearCfg();
$('#btnGears').onclick = () => {
  const n = Math.round(+$('#gN').value), lo = +$('#gLo').value, hi = +$('#gHi').value, wheel = Math.round(+$('#gWheel').value);
  if (!(n >= 2 && n <= 40)) return alert('Gears: 2–40');
  if (!(lo >= 0.3 && hi <= 8 && hi > lo)) return alert('Ratios: 0.3–8, highest > lowest');
  if (!(wheel >= 1500 && wheel <= 2400)) return alert('Wheel 1500–2400 mm');
  GCFG = { n, lo, hi, wheel }; store.set('gearcfg', GCFG); buildGears(); G.gear = Math.min(G.gear, GEARS.length - 1); ladderN = 0; showGearCfg(); toast('Gears saved');
};
$('#btnGearsReset').onclick = () => { GCFG = { n: 24, lo: 0.75, hi: 5.5, wheel: 2105 }; store.set('gearcfg', GCFG); buildGears(); G.gear = Math.min(G.gear, GEARS.length - 1); ladderN = 0; showGearCfg(); };
$('#btnGearDn').onclick = () => shift(-1); $('#btnGearUp').onclick = () => shift(1);
$('#btnGrDn').onclick = () => setGrade(-1); $('#btnGrUp').onclick = () => setGrade(1);
const setHH = () => { const hd = document.querySelector('header'); document.documentElement.style.setProperty('--hh', (hd.offsetTop + hd.offsetHeight) + 'px'); };
setHH();
window.addEventListener('resize', () => { setHH(); lastChart = 0; if (ed) previewEditor(); });

window.addEventListener('beforeunload', e => { if (R.running) { e.preventDefault(); e.returnValue = ''; } });

if (!navigator.bluetooth) {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) $('#banner').innerHTML = 'On iPad / iPhone, Safari and Chrome have no Bluetooth for websites. Install the free <b>Bluefy – Web BLE Browser</b> from the App Store and open this page in it.';
  $('#banner').style.display = 'block';
}
setHH();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
renderLast();
setInterval(tick, 250);
document.querySelectorAll('.uSpd').forEach(e => { e.textContent = U.vu(); });
