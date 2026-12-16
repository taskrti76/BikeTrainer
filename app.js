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
const PRESETS = [
  { name: 'Endurance 60 min', text: '10m 40%-65%\n40m 65% @90\n10m 65%-40%' },
  { name: 'Sweet spot 3×12', text: '10m 40%-70%\n3x(12m 90% @90; 4m 55%)\n8m 55%-40%' },
  { name: 'VO2max 5×3', text: '12m 40%-75%\n5x(3m 115% @100; 3m 50%)\n10m 50%-40%' },
  { name: 'Over-unders', text: '10m 40%-70%\n3x(4x(1m 105%; 1m 95%); 5m 50%)\n10m 50%-40%' },
  { name: 'Ramp 100→350 W', text: '5m 100\n20m 100-350\n5m 100' },
];
let workouts = store.get('workouts', null) || PRESETS.slice();
const saveWorkouts = () => store.set('workouts', workouts);

const live = { power: null, cad: null, hr: null, dataAt: 0, hrAt: 0 };
// soft start: hold light load until start cadence, then ramp to target
let SOFT = Object.assign({ on: true, cad: 70, rate: 20, floor: 40, steps: true }, store.get('soft', {}));
const T = { dev: null, cp: null, ok: false, lastSent: null, lastSendAt: 0, q: Promise.resolve(), manualOff: false };
const H = { dev: null, manualOff: false };
const R = {
  name: 'Free ride', text: null, wk: null, t: 0, running: false, paused: false,
  intensity: 100, manualW: store.get('manualW', 150), samples: [], lastTick: performance.now(), lastSample: 0,
};

// ---------- trainer (FTMS) ----------
const FTMS = 0x1826, CP = 0x2AD9, IBD = 0x2AD2, HRS = 0x180D, HRM = 0x2A37;

function setChip(id, state, name) {
  const el = $(id);
  el.className = 'chip ' + state;
  el.lastChild.textContent = name || (id === '#chipHR' ? 'HR' : 'Trainer');
}

function cpWrite(bytes) {
  const p = T.q.then(() => T.cp.writeValueWithResponse(new Uint8Array(bytes)));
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
  if (f & 0x40) { live.power = dv.getInt16(i, true); i += 2; }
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
    R.wk = w ? parseWorkout(w.text, ftp) : null;
  } catch (e) { alert(e.message); return false; }
  R.name = w ? w.name : 'Free ride'; R.text = w ? w.text : null;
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
  if (!T.ok && !confirm('Trainer not connected. Start anyway?')) return;
  R.t = 0; R.samples = []; R.running = true; R.paused = false;
  R.startedAt = Date.now(); T.lastSent = null; resetSoft();
  if (T.ok) cpWrite([0x07]).catch(() => {});
  keepAwake();
}

function finish(ask = true) {
  if (!R.running) return;
  if (ask && !confirm('Stop ride?')) return;
  R.running = false; R.paused = false;
  if (T.ok) cpWrite([0x08, 0x01]).catch(() => {});   // stop: releases ERG
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  if (R.samples.length > 10) {
    store.set('lastRide', { name: R.name, samples: R.samples });
    renderLast();
  }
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
  if (R.running && !R.paused) {
    R.t += dt;
    if (now - R.lastSample >= 1000) {
      R.lastSample = now;
      R.samples.push({
        ts: Date.now(), t: Math.round(R.t),
        p: fresh(live.power, live.dataAt), c: fresh(live.cad, live.dataAt),
        hr: fresh(live.hr, live.hrAt), tg: targetNow(),
      });
    }
    if (R.wk && R.t >= R.wk.total) finish(false);
  }
  const raw = targetNow();
  const tgt = R.running && !R.paused ? softTarget(raw, dt) : raw;
  if (!R.running || R.paused) R.softMsg = '';
  if (T.ok && R.running && !R.paused && tgt !== T.lastSent && now - T.lastSendAt >= 1000) {
    T.lastSent = tgt; T.lastSendAt = now;
    setPower(tgt).catch(e => console.warn(e));
  }
  render(raw);
}

// ---------- chart ----------
function zoneColor(w) {
  const r = w / ftp;
  return r < .55 ? '#6b7280' : r < .75 ? '#3b82f6' : r < .9 ? '#22c55e' : r < 1.05 ? '#eab308' : r < 1.2 ? '#f97316' : '#ef4444';
}

function sizeCanvas(cv) {
  const dpr = window.devicePixelRatio || 1;
  if (!cv.dataset.h) { cv.dataset.h = cv.getAttribute('height'); cv.style.height = cv.dataset.h + 'px'; }
  const w = cv.clientWidth, h = +cv.dataset.h;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

function drawChart(cv, wk, t, samples) {
  const { g, w, h } = sizeCanvas(cv);
  g.clearRect(0, 0, w, h);
  let total, maxP = 0;
  if (wk) {
    total = wk.total;
    for (const s of wk.steps) maxP = Math.max(maxP, s.p0, s.p1);
  } else {
    total = Math.max(600, (samples.length ? samples[samples.length - 1].t : 0) + 60);
  }
  for (const s of samples || []) if (s.p) maxP = Math.max(maxP, s.p);
  maxP = Math.max(maxP * 1.1, 100);
  const X = v => v / total * w, Y = p => h - p / maxP * (h - 6);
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
  g.strokeStyle = 'rgba(255,255,255,.25)'; g.setLineDash([4, 4]);
  g.beginPath(); g.moveTo(0, Y(ftp)); g.lineTo(w, Y(ftp)); g.stroke(); g.setLineDash([]);
  if (samples && samples.length) {
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath();
    let started = false;
    for (const s of samples) {
      if (s.p == null) { started = false; continue; }
      if (!started) { g.moveTo(X(s.t), Y(s.p)); started = true; } else g.lineTo(X(s.t), Y(s.p));
    }
    g.stroke();
  }
  if (t != null) {
    g.strokeStyle = '#4f9dff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(X(t), 0); g.lineTo(X(t), h); g.stroke();
  }
}

// ---------- render ----------
function setBig(id, v, unit) { $(id).innerHTML = (v == null ? '--' : Math.round(v)) + (unit ? '<small> ' + unit + '</small>' : ''); }

let lastChart = 0;
function render(tgt) {
  setBig('#vTarget', tgt, 'W');
  $('#vSoft').textContent = R.softMsg || '';
  setBig('#vPower', fresh(live.power, live.dataAt), 'W');
  setBig('#vCad', fresh(live.cad, live.dataAt), 'rpm');
  setBig('#vHR', fresh(live.hr, live.hrAt), 'bpm');
  $('#vName').textContent = R.name + (R.paused ? ' · PAUSED' : '');
  $('#vEl').textContent = fmt(R.t);
  $('#vTot').textContent = R.wk ? fmt(R.wk.total) : '∞';
  $('#btnStart').textContent = !R.running ? 'Start' : R.paused ? 'Resume' : 'Pause';
  $('#vInt').textContent = R.intensity + '%';
  $('#rowInt').style.display = R.wk ? '' : 'none';
  $('#rowMan').style.display = R.wk ? 'none' : '';
  $('#btnSkip').style.display = R.wk ? '' : 'none';
  let seg = '--', next = '', cadT = '';
  if (R.wk) {
    const k = stepAt(R.t);
    if (k >= 0) {
      const s = R.wk.steps[k];
      seg = fmt(s.start + s.dur - R.t);
      if (s.cad) cadT = '· target ' + s.cad;
      const n = R.wk.steps[k + 1];
      if (n) {
        const pw = n.p0 === n.p1 ? Math.round(n.p0 * R.intensity / 100) + ' W'
          : Math.round(n.p0 * R.intensity / 100) + '→' + Math.round(n.p1 * R.intensity / 100) + ' W';
        next = `Next: ${pw} for ${fmt(n.dur)}${n.cad ? ' @' + n.cad : ''}`;
      } else next = 'Last segment';
    } else seg = 'done';
  }
  $('#vSeg').textContent = seg;
  $('#vNext').textContent = next;
  $('#vCadT').textContent = cadT;
  const now = performance.now();
  if (now - lastChart > 1000 && $('#ride').classList.contains('act')) {
    lastChart = now;
    drawChart($('#cvRide'), R.wk, R.wk ? R.t : null, R.samples);
  }
}

// ---------- workouts tab ----------
let editIdx = -1;
function renderList() {
  const el = $('#wkList');
  el.innerHTML = '';
  workouts.forEach((w, i) => {
    let info = '';
    try { const s = workoutStats(parseWorkout(w.text, ftp)); info = `${fmt(s.total)} · avg ${Math.round(s.avg)} W · ${Math.round(s.kj)} kJ`; }
    catch (e) { info = 'Error: ' + e.message; }
    const row = document.createElement('div');
    row.className = 'wk';
    row.innerHTML = `<div class="n"></div><button class="b p">Ride</button><button class="b">Edit</button><button class="b d">✕</button>`;
    row.querySelector('.n').innerHTML = '<span></span><div></div>';
    row.querySelector('.n span').textContent = w.name;
    row.querySelector('.n div').textContent = info;
    const [bRide, bEdit, bDel] = row.querySelectorAll('button');
    bRide.onclick = () => loadWorkout(w);
    bEdit.onclick = () => openEditor(i);
    bDel.onclick = () => { if (confirm('Delete "' + w.name + '"?')) { workouts.splice(i, 1); saveWorkouts(); renderList(); } };
    el.appendChild(row);
  });
}

function openEditor(i) {
  editIdx = i;
  const w = i >= 0 ? workouts[i] : { name: '', text: '10m 50%-70%\n4x(5m 95%; 3m 55%)\n10m 50%' };
  $('#edTitle').textContent = i >= 0 ? 'Edit workout' : 'New workout';
  $('#edName').value = w.name;
  $('#edText').value = w.text;
  $('#editor').hidden = false;
  previewEditor();
  $('#editor').scrollIntoView({ behavior: 'smooth' });
}

function previewEditor() {
  try {
    const wk = parseWorkout($('#edText').value, ftp);
    const s = workoutStats(wk);
    $('#edErr').textContent = '';
    $('#edStats').textContent = `${fmt(s.total)} · avg ${Math.round(s.avg)} W · ${Math.round(s.kj)} kJ · ${wk.steps.length} segments`;
    drawChart($('#cvEd'), wk, null, null);
    return true;
  } catch (e) { $('#edErr').textContent = e.message; $('#edStats').textContent = ''; return false; }
}

function saveEditor() {
  if (!previewEditor()) return null;
  const w = { name: $('#edName').value.trim() || 'Untitled', text: $('#edText').value };
  if (editIdx >= 0) workouts[editIdx] = w; else { workouts.push(w); editIdx = workouts.length - 1; }
  saveWorkouts(); renderList();
  return w;
}

// ---------- settings / export ----------
function renderLast() {
  const lr = store.get('lastRide', null);
  if (!lr) { $('#lastInfo').textContent = 'None'; return; }
  const s = lr.samples, ps = s.filter(x => x.p != null), hs = s.filter(x => x.hr);
  const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : '--';
  $('#lastInfo').textContent = `${lr.name} · ${new Date(s[0].ts).toLocaleString()} · ${fmt(s.length)} · ` +
    `avg ${avg(ps.map(x => x.p))} W · HR ${avg(hs.map(x => x.hr))}`;
}

function exportTCX() {
  const lr = store.get('lastRide', null);
  if (!lr) return alert('No ride recorded yet');
  const s = lr.samples, iso = ts => new Date(ts).toISOString();
  const hs = s.filter(x => x.hr).map(x => x.hr);
  const kj = Math.round(s.reduce((a, x) => a + (x.p || 0), 0) / 1000);
  const pts = s.map(x => '<Trackpoint><Time>' + iso(x.ts) + '</Time>' +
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
<Lap StartTime="${iso(s[0].ts)}"><TotalTimeSeconds>${s.length}</TotalTimeSeconds><DistanceMeters>0</DistanceMeters>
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

// ---------- wiring ----------
function showTab(id) {
  document.querySelectorAll('section').forEach(s => s.classList.toggle('act', s.id === id));
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('act', b.dataset.tab === id));
  lastChart = 0;
  if (id === 'workouts') renderList();
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

$('#chipTrainer').onclick = connectTrainer;
$('#chipHR').onclick = connectHR;
$('#btnStart').onclick = start;
$('#btnStop').onclick = () => finish(true);
$('#btnSkip').onclick = skip;
$('#btnIntUp').onclick = () => { R.intensity = Math.min(150, R.intensity + 5); };
$('#btnIntDn').onclick = () => { R.intensity = Math.max(50, R.intensity - 5); };
const man = d => { R.manualW = Math.max(0, Math.min(1500, R.manualW + d)); store.set('manualW', R.manualW); };
$('#btnManUp').onclick = () => man(5); $('#btnManDn').onclick = () => man(-5);
$('#btnManUp10').onclick = () => man(10); $('#btnManDn10').onclick = () => man(-10);

$('#btnFree').onclick = () => loadWorkout(null);
$('#btnNew').onclick = () => openEditor(-1);
$('#btnImport').onclick = () => $('#fileZwo').click();
$('#fileZwo').onchange = async e => {
  for (const f of e.target.files) {
    try { workouts.push(zwoToText(await f.text())); } catch (err) { alert(f.name + ': ' + err.message); }
  }
  saveWorkouts(); renderList(); e.target.value = '';
};
$('#edText').oninput = previewEditor;
$('#edSave').onclick = () => { if (saveEditor()) $('#editor').hidden = true; };
$('#edRide').onclick = () => { const w = saveEditor(); if (w) { $('#editor').hidden = true; loadWorkout(w); } };
$('#edCancel').onclick = () => { $('#editor').hidden = true; };

$('#inFtp').value = ftp;
$('#btnFtp').onclick = () => {
  const v = +$('#inFtp').value;
  if (!(v >= 50 && v <= 600)) return alert('FTP 50–600 W');
  ftp = v; store.set('ftp', ftp);
  if (R.text && !R.running) { try { R.wk = parseWorkout(R.text, ftp); } catch {} }
  alert('FTP saved: ' + ftp + ' W' + (R.running ? ' (applies to next ride)' : ''));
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

window.addEventListener('beforeunload', e => { if (R.running) { e.preventDefault(); e.returnValue = ''; } });

if (!navigator.bluetooth) $('#banner').style.display = 'block';
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
renderLast();
setInterval(tick, 250);
