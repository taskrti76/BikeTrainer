// Detailed 2D map: shaded terrain tiles (rendered by mapworker.js), route by gradient, villages, landmarks, riders.
const TILE = 128;
let worker = null, busy = false, sentKey = null, failed = false;
const cache = new Map(), pending = new Set(), live = new Map();
let queue = [];
const ZOOMS = [700, 1800, 0];          // follow mode: metres across, 0 = whole route

function routeKey(R) {
  if (R._mapKey) return R._mapKey;
  const s = JSON.stringify(R.def); let h = 7;
  for (let i = 0; i < s.length; i += Math.max(1, s.length >> 12)) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (R._mapKey = h + ':' + s.length + ':' + R.N);
}
function bounds(R) {
  if (R._bb) return R._bb;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < R.N; i += 5) { x0 = Math.min(x0, R.X[i]); x1 = Math.max(x1, R.X[i]); z0 = Math.min(z0, R.Z[i]); z1 = Math.max(z1, R.Z[i]); }
  return (R._bb = { x0, x1, z0, z1 });
}
function ensureWorker() {
  if (worker || failed) return !failed;
  try {
    worker = new Worker(new URL('./mapworker.js', import.meta.url), { type: 'module' });
    worker.onmessage = e => {
      const { key, bmp } = e.data;
      pending.delete(key); busy = false;
      if (bmp) {
        cache.set(key, bmp);
        while (cache.size > 220) { const [k, b] = cache.entries().next().value; b.close && b.close(); cache.delete(k); }
        const rk = key.split('|')[0];
        for (const [cv, st] of live) if (st.rk === rk && cv.isConnected) redraw(cv);
      }
      pump();
    };
    worker.onerror = () => { failed = true; };
  } catch { failed = true; }
  return !failed;
}
function pump() {
  if (busy || !queue.length || !ensureWorker()) return;
  queue.sort((a, b) => a.prio - b.prio);
  const j = queue.shift();
  if (cache.has(j.key) || pending.has(j.key)) return pump();
  busy = true; pending.add(j.key);
  const msg = { key: j.key, res: j.res, x0: j.tx * TILE * j.res, z0: j.ty * TILE * j.res, n: TILE };
  if (sentKey !== j.rk) { msg.def = j.R.def; sentKey = j.rk; }
  worker.postMessage(msg);
}
let redrawT = 0;
function redraw(cv) {
  // a few tiles often arrive close together: draw once per frame
  if (redrawT) return;
  redrawT = requestAnimationFrame(() => { redrawT = 0; for (const [c, st] of live) if (c.isConnected && st.args) drawMap(...st.args); });
}

export function cycleMapZoom(cv) {
  const st = live.get(cv); if (!st) return 0;
  st.zoom = (st.zoom + 1) % ZOOMS.length;
  if (st.args) drawMap(...st.args);
  return st.zoom;
}

const gcol = g => g < 3 ? '#22C55E' : g < 6 ? '#EAB308' : g < 9 ? '#F97316' : '#EF4444';

export function drawMap(cv, R, sMe, others = [], follow = false) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  let st = live.get(cv);
  if (!st) live.set(cv, st = { zoom: 0 });
  const rk = routeKey(R);
  if (st.rk !== rk) queue = queue.filter(j => j.cv !== cv);
  st.rk = rk; st.args = [cv, R, sMe, others, follow];
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const bb = bounds(R), F = R.F;
  let sc = Math.min((w - 28) / (bb.x1 - bb.x0 || 1), (h - 28) / (bb.z1 - bb.z0 || 1)), cx = (bb.x0 + bb.x1) / 2, cz = (bb.z0 + bb.z1) / 2;
  const iMe = sMe != null ? Math.min(R.N - 1, Math.max(0, Math.floor(sMe / R.ds))) : 0;
  if (follow && sMe != null && ZOOMS[st.zoom]) { cx = R.X[iMe]; cz = R.Z[iMe]; sc = Math.min(w, h) / ZOOMS[st.zoom]; }
  const SX = x => w / 2 + (x - cx) * sc, SY = z => h / 2 + (z - cz) * sc;
  // terrain
  g.fillStyle = '#1B1F27'; g.fillRect(0, 0, w, h);
  const mpp = 1 / (sc * dpr);
  let res = 1; while (res * 2 <= mpp * 1.15 && res < 1024) res *= 2;
  const vx0 = cx - w / 2 / sc, vx1 = cx + w / 2 / sc, vz0 = cz - h / 2 / sc, vz1 = cz + h / 2 / sc;
  queue = queue.filter(j => j.cv !== cv);
  for (const r of [res * 4, res * 2, res]) {
    const span = TILE * r;
    for (let tx = Math.floor(vx0 / span); tx <= Math.floor(vx1 / span); tx++) for (let ty = Math.floor(vz0 / span); ty <= Math.floor(vz1 / span); ty++) {
      const key = rk + '|' + r + '|' + tx + '|' + ty, bmp = cache.get(key);
      if (bmp) { cache.delete(key); cache.set(key, bmp); g.drawImage(bmp, SX(tx * span) - 0.3, SY(ty * span) - 0.3, span * sc + 0.6, span * sc + 0.6); }
      else if (r === res && !pending.has(key)) {
        const mx = (tx + 0.5) * span, mz = (ty + 0.5) * span;
        queue.push({ key, rk, R, res: r, tx, ty, cv, prio: Math.hypot(mx - cx, mz - cz) });
      }
    }
  }
  pump();
  g.lineCap = g.lineJoin = 'round';
  const stepI = Math.max(1, Math.floor(1.6 / (sc * R.ds)));
  // villages
  if (F) for (const v of F.villages) {
    if (sc > 0.12) {
      g.fillStyle = '#EDE6D6'; g.strokeStyle = 'rgba(30,30,30,.55)'; g.lineWidth = 0.6;
      const hs = Math.max(2, 7 * sc);
      for (const hh of v.houses) { g.save(); g.translate(SX(hh.x), SY(hh.z)); g.rotate(-hh.rot); g.fillRect(-hs / 2, -hs * 0.7, hs, hs * 1.4); g.strokeRect(-hs / 2, -hs * 0.7, hs, hs * 1.4); g.restore(); }
      if (v.church) { g.fillStyle = '#B9A06A'; g.save(); g.translate(SX(v.church.x), SY(v.church.z)); g.rotate(-v.church.rot); g.fillRect(-4.5 * sc - 1, -8 * sc - 1, 9 * sc + 2, 16 * sc + 2); g.restore(); }
      g.strokeStyle = 'rgba(70,70,70,.9)'; g.lineWidth = Math.max(1.2, 5 * sc);
      g.beginPath(); g.moveTo(SX(v.x - v.dx * v.len), SY(v.z - v.dz * v.len)); g.lineTo(SX(v.x + v.dx * v.len), SY(v.z + v.dz * v.len)); g.stroke();
    } else { g.fillStyle = '#EDE6D6'; g.beginPath(); g.arc(SX(v.x), SY(v.z), 3, 0, 7); g.fill(); }
  }
  // route: dark casing, then gradient colours ahead and grey behind
  g.strokeStyle = 'rgba(8,10,14,.8)'; g.lineWidth = sc > 0.3 ? 7 : 5.5; g.beginPath();
  for (let i = 0; i < R.N; i += stepI) { const x = SX(R.X[i]), y = SY(R.Z[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
  g.lineWidth = sc > 0.3 ? 4 : 3;
  let cur = null;
  for (let i = 0; i < R.N - 1; i += stepI) {
    const j = Math.min(R.N - 1, i + stepI), c = sMe != null && i < iMe ? '#9AA3B2' : gcol(R.G[i]);
    if (c !== cur) { if (cur) g.stroke(); g.strokeStyle = cur = c; g.beginPath(); g.moveTo(SX(R.X[i]), SY(R.Z[i])); }
    g.lineTo(SX(R.X[j]), SY(R.Z[j]));
  }
  if (cur) g.stroke();
  for (const [i0, i1] of R.tunnels) {
    g.strokeStyle = '#0A0C10'; g.lineWidth = 3; g.setLineDash([3, 3]); g.beginPath();
    for (let i = i0; i <= i1; i += stepI) { const x = SX(R.X[i]), y = SY(R.Z[i]); i === i0 ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke(); g.setLineDash([]);
  }
  if (F) for (const b of F.bridges) {
    const i = (b.i0 + b.i1) >> 1, hh = R.H[i], x = SX(R.X[i]), y = SY(R.Z[i]), L = Math.max(4, (b.i1 - b.i0) * R.ds * sc / 2), nx = -Math.sin(hh) * 4, nz = Math.cos(hh) * 4, tx = Math.cos(hh) * L, tz = Math.sin(hh) * L;
    g.strokeStyle = '#F4F4F2'; g.lineWidth = 1.5; g.beginPath();
    for (const sd of [-1, 1]) { g.moveTo(x - tx + nx * sd, y - tz + nz * sd); g.lineTo(x + tx + nx * sd, y + tz + nz * sd); }
    g.stroke();
  }
  // km (or mile) markers
  const imp = globalThis.ERG_UNITS === 'imperial', UNIT = imp ? 1609.344 : 1000, ts = globalThis.UI_TS || 1;
  const kmPx = UNIT * sc, every = kmPx > 26 * ts ? 1 : kmPx > 6 ? 5 : kmPx > 2.5 ? 10 : 0;
  g.font = `600 ${Math.round(10 * ts)}px Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (every) for (let k = every; k * UNIT < R.length - 200; k += every) {
    const i = Math.round(k * UNIT / R.ds), x = SX(R.X[i]), y = SY(R.Z[i]);
    if (x < -10 || y < -10 || x > w + 10 || y > h + 10) continue;
    g.fillStyle = '#FFFFFF'; g.strokeStyle = '#0A0C10'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(x, y, 6.5 * ts, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#0A0C10'; g.fillText(String(k), x, y + 0.5);
  }
  // landmarks
  if (F) {
    for (const s of F.summits) {
      const x = SX(R.X[s.i]), y = SY(R.Z[s.i]);
      g.fillStyle = '#FFD43B'; g.strokeStyle = '#0A0C10'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x + 6, y + 4); g.lineTo(x - 6, y + 4); g.closePath(); g.fill(); g.stroke();
      if (sc > 0.05) label(g, imp ? `${Math.round(s.e * 3.28084)} ft` : `${Math.round(s.e)} m`, x, y - 14, '#FFD43B');
    }
    if (F.lighthouse && sc > 0.04) { const x = SX(F.lighthouse.x), y = SY(F.lighthouse.z); g.fillStyle = '#C8322A'; g.fillRect(x - 2, y - 6, 4, 9); g.fillStyle = '#FFF'; g.fillRect(x - 2, y - 3, 4, 2); }
    if (sc > 0.03) for (const t of F.turbines) { const x = SX(t.x), y = SY(t.z); g.strokeStyle = '#F4F4F2'; g.lineWidth = 1.3; g.beginPath(); for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.4; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5); } g.stroke(); }
    if (sc > 0.05) for (const v of F.villages) label(g, v.name, SX(v.x), SY(v.z) - 12, '#FFFFFF');
  }
  // start, finish, riders
  const sx = SX(R.X[0]), sy = SY(R.Z[0]), fx = SX(R.X[R.N - 1]), fy = SY(R.Z[R.N - 1]);
  g.fillStyle = '#34D399'; g.strokeStyle = '#0A0C10'; g.lineWidth = 2; g.beginPath(); g.arc(sx, sy, 5, 0, 7); g.fill(); g.stroke();
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { g.fillStyle = (a + b) % 2 ? '#111' : '#FFF'; g.fillRect(fx - 4.5 + a * 3, fy - 4.5 + b * 3, 3, 3); }
  for (const o of others) { const i = Math.min(R.N - 1, Math.floor(o.s / R.ds)); g.fillStyle = o.color; g.strokeStyle = '#0A0C10'; g.lineWidth = 1.5; g.beginPath(); g.arc(SX(R.X[i]), SY(R.Z[i]), 4, 0, 7); g.fill(); g.stroke(); }
  if (sMe != null) {
    const x = SX(R.X[iMe]), y = SY(R.Z[iMe]), a = R.H[iMe];
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = '#FF8A3D'; g.strokeStyle = '#0A0C10'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(9, 0); g.lineTo(-6, 6); g.lineTo(-3, 0); g.lineTo(-6, -6); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
  // scale bar + north
  const want = w * 0.28 / sc;
  const steps = imp ? [[30.48, '100 ft'], [76.2, '250 ft'], [152.4, '500 ft'], [402.3, '¼ mi'], [804.7, '½ mi'], [1609.3, '1 mi'], [3218.7, '2 mi'], [8046.7, '5 mi'], [16093, '10 mi']]
    : [[20, '20 m'], [50, '50 m'], [100, '100 m'], [200, '200 m'], [500, '500 m'], [1000, '1 km'], [2000, '2 km'], [5000, '5 km'], [10000, '10 km'], [20000, '20 km']];
  const [nice, niceL] = steps.find(v => v[0] >= want * 0.6) || steps[steps.length - 1], L = nice * sc;
  g.fillStyle = 'rgba(10,12,16,.6)'; g.fillRect(6, h - 20, L + 12, 15);
  g.strokeStyle = '#FFF'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(12, h - 9); g.lineTo(12, h - 13); g.moveTo(12, h - 11); g.lineTo(12 + L, h - 11); g.moveTo(12 + L, h - 9); g.lineTo(12 + L, h - 13); g.stroke();
  g.font = '600 9px Inter, system-ui, sans-serif'; g.fillStyle = '#FFF'; g.textAlign = 'left'; g.fillText(niceL, 16 + L, h - 11);
  g.textAlign = 'center'; g.fillStyle = 'rgba(10,12,16,.6)'; g.beginPath(); g.arc(w - 13, 13, 9, 0, 7); g.fill();
  g.fillStyle = '#FFF'; g.font = '700 10px Inter, system-ui, sans-serif'; g.fillText('N', w - 13, 13.5);
  if (follow && w > 200) { g.textAlign = 'right'; g.font = '600 9px Inter, system-ui, sans-serif'; g.fillStyle = 'rgba(255,255,255,.75)'; g.fillText(ZOOMS[st.zoom] ? `zoom ${st.zoom + 1} · tap` : 'route · tap', w - 6, h - 11); }
}
function label(g, t, x, y, c) {
  g.font = `700 ${Math.round(11 * (globalThis.UI_TS || 1))}px Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 3; g.strokeStyle = 'rgba(10,12,16,.85)'; g.strokeText(t, x, y); g.fillStyle = c; g.fillText(t, x, y);
}
