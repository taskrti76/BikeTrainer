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

if (typeof module !== 'undefined') module.exports = { parseWorkout, workoutStats, splitTop, parseDur, parsePow };
