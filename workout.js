// Workout text format ("ERG script"):
//   10m 150            steady 150 W for 10 min
//   5m 50%-75%         ramp from 50% to 75% FTP over 5 min
//   30s 300 @100       steady 300 W, target cadence 100 rpm
//   5x(1m 120%; 1m 50%)  repeat block (can be nested)
//   # comment
// Items separated by newline, ';' or ','. Durations: 1h, 10m, 30s, 1m30s.

function splitTop(s) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth < 0) throw new Error('Unbalanced ")"');
    if (depth === 0 && (ch === ';' || ch === '\n' || ch === ',')) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  if (depth !== 0) throw new Error('Unbalanced "("');
  out.push(cur);
  return out.map(x => x.trim()).filter(Boolean);
}

function parseDur(tok) {
  if (!tok) return null;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(tok);
  if (!m) return null;
  const d = (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0));
  return d > 0 ? d : null;
}

function parsePow(tok) {
  const m = /^(\d+(?:\.\d+)?)(%?)(?:-(\d+(?:\.\d+)?)(%?))?$/.exec(tok || '');
  if (!m) return null;
  const a = +m[1], pa = m[2] === '%';
  const hasB = m[3] !== undefined;
  return { a, pa, b: hasB ? +m[3] : a, pb: hasB ? (m[4] === '%' || pa) : pa };
}

function parseWorkout(text, ftp) {
  const steps = [];
  function block(s, depth) {
    if (depth > 5) throw new Error('Repeats nested too deep');
    for (const item of splitTop(s)) {
      const r = /^(\d+)\s*x\s*\(([\s\S]*)\)$/i.exec(item);
      if (r) {
        const n = +r[1];
        if (n < 1 || n > 200) throw new Error('Bad repeat count in "' + item + '"');
        for (let i = 0; i < n; i++) block(r[2], depth + 1);
        continue;
      }
      const toks = item.split(/\s+/);
      const dur = parseDur(toks[0]);
      if (!dur) throw new Error('Bad duration "' + toks[0] + '" in "' + item + '"');
      const pw = parsePow(toks[1]);
      if (!pw) throw new Error('Bad power in "' + item + '"');
      let cad = null;
      if (toks[2]) {
        const c = /^@(\d+)$/.exec(toks[2]);
        if (!c) throw new Error('Bad cadence in "' + item + '" (use @90)');
        cad = +c[1];
      }
      if (toks.length > 3) throw new Error('Too many parts in "' + item + '"');
      steps.push({
        dur,
        p0: pw.pa ? pw.a * ftp / 100 : pw.a,
        p1: pw.pb ? pw.b * ftp / 100 : pw.b,
        cad,
      });
    }
  }
  block(text.replace(/#[^\n]*/g, ''), 0);
  if (!steps.length) throw new Error('Empty workout');
  let t = 0;
  for (const s of steps) { s.start = t; t += s.dur; }
  return { steps, total: t };
}

function workoutStats(wk) {
  let j = 0;
  for (const s of wk.steps) j += (s.p0 + s.p1) / 2 * s.dur;
  return { total: wk.total, avg: j / wk.total, kj: j / 1000 };
}

// Zwift .zwo -> ERG script
function zwoToText(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const wk = doc.querySelector('workout');
  if (!wk) throw new Error('No <workout> element in file');
  const pct = v => {
    const x = parseFloat(v);
    if (isNaN(x)) throw new Error('Bad power value in .zwo');
    return Math.round(x * 100) + '%';
  };
  const dur = v => {
    const s = Math.max(1, Math.round(parseFloat(v)));
    const m = Math.floor(s / 60), r = s % 60;
    return (m ? m + 'm' : '') + (r ? r + 's' : '');
  };
  const cadOf = v => (v ? ' @' + Math.round(+v) : '');
  const lines = [];
  for (const el of wk.children) {
    const a = n => el.getAttribute(n);
    switch (el.tagName) {
      case 'SteadyState':
        lines.push(`${dur(a('Duration'))} ${pct(a('Power'))}${cadOf(a('Cadence'))}`); break;
      case 'Warmup': case 'Cooldown': case 'Ramp':
        lines.push(`${dur(a('Duration'))} ${pct(a('PowerLow'))}-${pct(a('PowerHigh'))}${cadOf(a('Cadence'))}`); break;
      case 'IntervalsT':
        lines.push(`${a('Repeat') || 1}x(${dur(a('OnDuration'))} ${pct(a('OnPower'))}${cadOf(a('Cadence'))}; ` +
          `${dur(a('OffDuration'))} ${pct(a('OffPower'))}${cadOf(a('CadenceResting'))})`); break;
      case 'FreeRide':
        lines.push(`${dur(a('Duration'))} 50%`); break;
      case 'MaxEffort':
        lines.push(`${dur(a('Duration'))} 150%`); break;
    }
  }
  const name = (doc.querySelector('name') || {}).textContent;
  return { name: (name || 'Imported').trim(), text: lines.join('\n') };
}

// ---------- block model (used by the builder) ----------
// step:   { t:'step', kind:'warm'|'work'|'rec'|'cool', dur:s, unit:'W'|'%', p0, p1, ramp:bool, cad:null|rpm }
// repeat: { t:'rep', n, items:[...] }

const DEF_P = { warm: 50, work: 90, rec: 55, cool: 50 };
function newStep(kind = 'work') {
  if (kind === 'warm') return { t: 'step', kind, dur: 600, unit: '%', p0: 40, p1: 70, ramp: true, cad: null };
  if (kind === 'cool') return { t: 'step', kind, dur: 600, unit: '%', p0: 65, p1: 40, ramp: true, cad: null };
  return { t: 'step', kind, dur: kind === 'rec' ? 120 : 300, unit: '%', p0: DEF_P[kind], p1: DEF_P[kind], ramp: false, cad: null };
}
function newRepeat() {
  const on = newStep('work'); on.dur = 180; on.p0 = on.p1 = 110;
  return { t: 'rep', n: 4, items: [on, newStep('rec')] };
}

function treeToSteps(tree, ftp) {
  const steps = [];
  (function walk(arr, depth) {
    if (depth > 5) throw new Error('Repeats nested too deep');
    for (const n of arr) {
      if (n.t === 'rep') {
        if (!(n.n >= 1)) throw new Error('Repeat count must be at least 1');
        for (let i = 0; i < n.n; i++) walk(n.items, depth + 1);
        continue;
      }
      if (!(n.dur > 0)) throw new Error('A step has 0 duration');
      const w = v => (n.unit === '%' ? v * ftp / 100 : v);
      const p0 = w(+n.p0 || 0), p1 = n.ramp ? w(+n.p1 || 0) : p0;
      steps.push({ dur: n.dur, p0, p1, cad: n.cad || null, kind: n.kind });
    }
  })(tree, 0);
  if (!steps.length) throw new Error('Workout has no steps');
  let t = 0;
  for (const s of steps) { s.start = t; t += s.dur; }
  return { steps, total: t };
}

// guess step kinds for converted workouts
function tagKinds(tree) {
  const mark = (arr, top) => {
    arr.forEach((n, i) => {
      if (n.t === 'rep') { mark(n.items, false); return; }
      if (n.kind) return;
      if (top && i === 0 && n.ramp && n.p1 > n.p0) n.kind = 'warm';
      else if (top && i === arr.length - 1 && (n.ramp ? n.p1 < n.p0 : n.p0 <= (n.unit === '%' ? 55 : 120))) n.kind = 'cool';
      else n.kind = n.p0 <= (n.unit === '%' ? 60 : 130) && !n.ramp ? 'rec' : 'work';
    });
  };
  mark(tree, true);
  return tree;
}

// old text script -> blocks
function textToTree(text) {
  const block = (s, depth) => {
    if (depth > 5) throw new Error('Repeats nested too deep');
    const out = [];
    for (const item of splitTop(s)) {
      const r = /^(\d+)\s*x\s*\(([\s\S]*)\)$/i.exec(item);
      if (r) { out.push({ t: 'rep', n: +r[1], items: block(r[2], depth + 1) }); continue; }
      const toks = item.split(/\s+/);
      const dur = parseDur(toks[0]);
      const pw = parsePow(toks[1]);
      if (!dur || !pw) throw new Error('Cannot read "' + item + '"');
      const c = toks[2] && /^@(\d+)$/.exec(toks[2]);
      out.push({ t: 'step', dur, unit: pw.pa ? '%' : 'W', p0: pw.a, p1: pw.b, ramp: pw.a !== pw.b, cad: c ? +c[1] : null });
    }
    return out;
  };
  return tagKinds(block(text.replace(/#[^\n]*/g, ''), 0));
}

// Zwift .zwo -> blocks
function zwoToTree(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const wk = doc.querySelector('workout');
  if (!wk) throw new Error('No <workout> element in file');
  const pct = v => { const x = parseFloat(v); if (isNaN(x)) throw new Error('Bad power value in .zwo'); return Math.round(x * 100); };
  const sec = v => Math.max(1, Math.round(parseFloat(v)));
  const cadOf = v => (v ? Math.round(+v) : null);
  const S = (kind, dur, p0, p1, cad) => ({ t: 'step', kind, dur, unit: '%', p0, p1, ramp: p0 !== p1, cad });
  const tree = [];
  for (const el of wk.children) {
    const a = n => el.getAttribute(n);
    switch (el.tagName) {
      case 'SteadyState': { const p = pct(a('Power')); tree.push(S(p <= 60 ? 'rec' : 'work', sec(a('Duration')), p, p, cadOf(a('Cadence')))); break; }
      case 'Warmup': tree.push(S('warm', sec(a('Duration')), pct(a('PowerLow')), pct(a('PowerHigh')), cadOf(a('Cadence')))); break;
      case 'Cooldown': tree.push(S('cool', sec(a('Duration')), pct(a('PowerLow')), pct(a('PowerHigh')), cadOf(a('Cadence')))); break;
      case 'Ramp': tree.push(S('work', sec(a('Duration')), pct(a('PowerLow')), pct(a('PowerHigh')), cadOf(a('Cadence')))); break;
      case 'IntervalsT': {
        const on = pct(a('OnPower')), off = pct(a('OffPower'));
        tree.push({ t: 'rep', n: +(a('Repeat') || 1), items: [
          S('work', sec(a('OnDuration')), on, on, cadOf(a('Cadence'))),
          S('rec', sec(a('OffDuration')), off, off, cadOf(a('CadenceResting'))),
        ] });
        break;
      }
      case 'FreeRide': tree.push(S('rec', sec(a('Duration')), 50, 50, null)); break;
      case 'MaxEffort': tree.push(S('work', sec(a('Duration')), 150, 150, null)); break;
    }
  }
  if (!tree.length) throw new Error('No supported steps in .zwo');
  const name = (doc.querySelector('name') || {}).textContent;
  return { name: (name || 'Imported').trim(), tree };
}

if (typeof module !== 'undefined') module.exports = { parseWorkout, workoutStats, splitTop, parseDur, parsePow, textToTree, treeToSteps, newStep, newRepeat };
