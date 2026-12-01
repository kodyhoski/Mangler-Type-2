import { OPS, LANGS, newStep, toRecipe, parseRecipe, clamp } from './ops.js';

const $ = id => document.getElementById(id);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } },
                set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

let steps = [];
let source = null;   // { mono: Float32Array, sr, name }
let sourceB = null;  // second sound for Kyma morph / cross filter
let result = null;   // { blob, name }
let busy = false, ready = false;
const closed = new WeakSet(); // collapsed step cards

// ---------- engine ----------
const worker = new Worker('worker.js', { type: 'module' });
worker.onmessage = ({ data }) => {
  if (data.type === 'ready') { ready = true; setStatus(source ? 'Ready.' : 'Load a sound or tap Test sound.'); updateRender(); }
  else if (data.type === 'progress') setStatus(data.step < data.total ? `Step ${data.step + 1}/${data.total}: ${data.label}…` : 'Finishing…');
  else if (data.type === 'done') onDone(data);
  else if (data.type === 'error') { busy = false; updateRender(); setStatus(data.message, true); }
};
worker.onerror = e => setStatus('Engine error: ' + (e.message || 'failed to start'), true);
worker.postMessage({ type: 'init' });

function setStatus(t, err) { $('status').textContent = t; $('status').classList.toggle('err', !!err); }
function updateRender() { $('renderBtn').disabled = !ready || busy || !source || !steps.length; }

// ---------- source ----------
$('loadBtn').onclick = () => $('file').click();
$('loadBBtn').onclick = () => $('fileB').click();
$('file').onchange = e => loadFile(e, (m, sr, name) => setSource(m, sr, name));
$('fileB').onchange = e => loadFile(e, (m, sr, name) => setSourceB(m, sr, name));
async function loadFile(e, done) {
  const f = e.target.files[0]; if (!f) return;
  setStatus('Decoding…');
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const ab = await f.arrayBuffer();
    const buf = await new Promise((res, rej) => {
      const p = ctx.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej);
    });
    ctx.close && ctx.close();
    done(toMono(buf), buf.sampleRate, f.name.replace(/\.[^.]+$/, ''));
  } catch (err) { setStatus("Couldn't decode that file. Try WAV, AIFF, M4A or MP3.", true); }
  e.target.value = '';
}
function setSourceB(mono, sr, name) {
  sourceB = { mono, sr, name };
  $('srcBInfo').textContent = `B: ${name}, ${(mono.length / sr).toFixed(2)} s` + (source && source.sr !== sr ? ' (will be resampled to match A)' : '');
  setStatus(ready ? 'Ready.' : 'Loading engine…');
}
$('clearBBtn').onclick = () => { sourceB = null; $('srcBInfo').textContent = 'No Sound B. Only needed for Kyma morph and cross filter.'; };
$('demoBtn').onclick = () => {
  const sr = 48000, n = sr * 3, x = new Float32Array(n);
  [220, 277.18, 329.63, 440, 329.63, 277.18].forEach((f, i) => {
    const s = Math.floor(i * 0.45 * sr);
    for (let j = 0; j < 0.6 * sr && s + j < n; j++) {
      const t = j / sr, env = Math.exp(-t * 5); let v = 0;
      for (let k = 1; k < 8; k++) v += Math.sin(2 * Math.PI * f * k * t) / k;
      x[s + j] += v * env;
    }
  });
  normalize(x, 0.8);
  setSource(x, sr, 'test-sound');
};

function toMono(buf) {
  const n = buf.length, out = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / buf.numberOfChannels; }
  return out;
}
function setSource(mono, sr, name) {
  source = { mono, sr, name };
  const dur = mono.length / sr;
  $('srcInfo').textContent = `${name}: ${dur.toFixed(2)} s, mono ${sr / 1000} kHz` + (dur > 30 ? '. Long sounds with big stretches can run out of memory on a phone.' : '');
  const p = $('srcPlayer'); p.hidden = false; p.src = URL.createObjectURL(new Blob([encodeWav(mono, sr, 16)], { type: 'audio/wav' }));
  setStatus(ready ? 'Ready.' : 'Loading engine…'); updateRender();
}

// ---------- chain UI ----------
function buildAddGrid() {
  const g = $('addGrid'); g.innerHTML = '';
  for (const lang of LANGS) {
    const l = document.createElement('div'); l.className = 'lbl'; l.textContent = lang + (lang === 'Kyma' ? ' (style)' : ''); g.appendChild(l);
    for (const [k, op] of Object.entries(OPS)) if (op.lang === lang) {
      const b = document.createElement('button'); b.className = 'small lang-' + lang.toLowerCase();
      b.textContent = '+ ' + op.label + (op.engine === 'cdp' ? (op.domain === 'ana' ? ' ·spec' : ' ·wave') : '');
      b.onclick = () => { steps.forEach(x => closed.add(x)); steps.push(newStep(k)); changed(); setTimeout(() => $('chain').lastChild.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); }; g.appendChild(b);
    }
  }
}

function renderChain() {
  const c = $('chain'); c.innerHTML = '';
  if (!steps.length) { c.innerHTML = '<div class="empty">Add a process above. Steps run top to bottom.</div>'; return; }
  steps.forEach((s, i) => {
    const op = OPS[s.op];
    const el = document.createElement('div'); el.className = 'step lang-' + op.lang.toLowerCase();
    el.innerHTML = `<div class="step-head"><span class="tag">${i + 1} · ${op.lang}${op.needsB ? ' · needs B' : ''}</span><b>${op.label}</b></div><div class="desc">${op.desc}</div>`;
    const head = el.firstChild;
    const mk = (t, fn, dis) => { const b = document.createElement('button'); b.className = 'small'; b.textContent = t; b.disabled = dis; b.onclick = fn; head.appendChild(b); };
    mk('↑', () => { [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; changed(); }, i === 0);
    mk('↓', () => { [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]]; changed(); }, i === steps.length - 1);
    mk('✕', () => { steps.splice(i, 1); changed(); });
    const title = head.querySelector('b'); title.style.cursor = 'pointer';
    title.textContent = (closed.has(s) ? '▸ ' : '▾ ') + op.label;
    title.onclick = () => { closed.has(s) ? closed.delete(s) : closed.add(s); renderChain(); };
    if (closed.has(s)) { el.querySelector('.desc').remove(); const sum = document.createElement('div'); sum.className = 'desc'; sum.textContent = toRecipe([s]).split(' ').slice(1).join('  '); el.appendChild(sum); }
    else for (const d of op.params) el.appendChild(paramUI(s, d));
    c.appendChild(el);
  });
}

function paramUI(s, d) {
  const w = document.createElement('div'); w.className = 'param';
  if (d.type === 'text') {
    w.innerHTML = `<div class="top"><span>${d.label}</span></div>`;
    const t = document.createElement('input'); t.type = 'text'; t.value = s.p[d.k]; t.autocapitalize = 'off'; t.autocorrect = 'off';
    t.onchange = () => { s.p[d.k] = t.value.trim().replace(/\s/g, ''); changed(false); };
    w.appendChild(t); return w;
  }
  const ramping = s.p[d.k + '2'] != null;
  const top = document.createElement('div'); top.className = 'top';
  const fmt = v => d.step < 1 ? Number(v).toFixed(2) : v;
  const valTxt = () => fmt(s.p[d.k]) + (s.p[d.k + '2'] != null ? ' → ' + fmt(s.p[d.k + '2']) : '');
  top.innerHTML = `<span>${d.label}</span><span class="val">${valTxt()}</span>`;
  w.appendChild(top);
  const slider = key => {
    const r = document.createElement('input'); r.type = 'range'; r.min = d.min; r.max = d.max; r.step = d.step; r.value = s.p[key];
    r.oninput = () => { s.p[key] = Number(r.value); OPS[s.op].fix && OPS[s.op].fix(s.p); top.lastChild.textContent = valTxt(); };
    r.onchange = () => changed(false);
    return r;
  };
  w.appendChild(slider(d.k));
  if (d.ramp) {
    const lab = document.createElement('label'); lab.className = 'ramp';
    lab.innerHTML = `<input type="checkbox" ${ramping ? 'checked' : ''}> glide to an end value over the sound`;
    lab.firstChild.onchange = e => { if (e.target.checked) s.p[d.k + '2'] = s.p[d.k]; else delete s.p[d.k + '2']; changed(); };
    w.appendChild(lab);
    if (ramping) w.appendChild(slider(d.k + '2'));
  }
  return w;
}

function changed(rerender = true) {
  if (rerender) renderChain();
  $('recipe').value = toRecipe(steps); $('recipeErr').textContent = '';
  store.set('tl.chain2', JSON.stringify(steps)); updateRender();
}

$('applyRecipe').onclick = () => {
  try { steps = parseRecipe($('recipe').value); steps.slice(0, -1).forEach(x => closed.add(x)); changed(); }
  catch (e) { $('recipeErr').textContent = e.message; }
};
$('copyRecipe').onclick = () => { navigator.clipboard && navigator.clipboard.writeText($('recipe').value); setStatus('Recipe copied.'); };
$('fft').onchange = () => store.set('tl.fft', $('fft').value);

// ---------- render ----------
$('renderBtn').onclick = () => {
  if (busy || !source) return;
  for (const s of steps) if (s.op === 'shuffle' && !/^[a-z]+-[a-z]+$/.test(s.p.pattern)) { setStatus('Shuffle pattern must look like abcd-dcba.', true); return; }
  busy = true; updateRender(); setStatus('Starting…');
  if (steps.some(s => OPS[s.op].needsB) && !sourceB) { busy = false; updateRender(); setStatus('This chain needs Sound B (Kyma morph / cross filter). Load one under Source.', true); return; }
  const wav = encodeWav(source.mono, source.sr, 32);
  const wavB = sourceB ? encodeWav(resample(sourceB.mono, sourceB.sr, source.sr), source.sr, 32) : null;
  worker.postMessage({ type: 'render', wav, wavB, steps, fft: Number($('fft').value) }, wavB ? [wav, wavB] : [wav]);
};

function onDone({ wav, log }) {
  busy = false; updateRender();
  try {
    const { data, sr } = decodeWav(new Uint8Array(wav));
    if ($('norm').checked) normalize(data, 0.891);
    const name = `${source.name}_${steps.map(s => s.op).join('-')}`.slice(0, 80) + '.wav';
    result = { blob: new Blob([encodeWav(data, sr, 24)], { type: 'audio/wav' }), name, data, sr };
    $('outPlayer').src = URL.createObjectURL(result.blob);
    $('resultSec').hidden = false; $('log').textContent = log;
    setStatus(`Done: ${(data.length / sr).toFixed(2)} s.`);
    $('resultSec').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (e) { setStatus('Could not read result: ' + e.message, true); }
}

$('saveBtn').onclick = async () => {
  if (!result) return;
  const file = new File([result.blob], result.name, { type: 'audio/wav' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(result.blob); a.download = result.name; a.click();
};
$('reuseBtn').onclick = () => { if (result) { setSource(result.data.slice(), result.sr, result.name.replace(/\.wav$/, '')); window.scrollTo({ top: 0, behavior: 'smooth' }); } };

// ---------- WAV helpers ----------
function resample(x, from, to) {
  if (from === to) return x;
  const n = Math.floor(x.length * to / from), y = new Float32Array(n), r = from / to;
  for (let i = 0; i < n; i++) { const p = i * r, j = Math.floor(p), f = p - j; y[i] = (x[j] || 0) * (1 - f) + (x[j + 1] || 0) * f; }
  return y;
}
function normalize(x, target) { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); if (m > 0) { const g = target / m; for (let i = 0; i < x.length; i++) x[i] *= g; } }

function encodeWav(x, sr, bits) {
  const bps = bits / 8, fmt = bits === 32 ? 3 : 1, n = x.length;
  const buf = new ArrayBuffer(44 + n * bps), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * bps, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, fmt, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * bps, true);
  v.setUint16(32, bps, true); v.setUint16(34, bits, true); w(36, 'data'); v.setUint32(40, n * bps, true);
  let o = 44;
  for (let i = 0; i < n; i++, o += bps) {
    const s = Math.max(-1, Math.min(1, x[i]));
    if (bits === 32) v.setFloat32(o, x[i], true);
    else if (bits === 16) v.setInt16(o, Math.round(s * 32767), true);
    else { const q = Math.round(s * 8388607); v.setUint8(o, q & 255); v.setUint8(o + 1, (q >> 8) & 255); v.setUint8(o + 2, (q >> 16) & 255); }
  }
  return buf;
}

function decodeWav(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 12, fmt, ch, sr, bits, data;
  while (i + 8 <= b.length) {
    const id = String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]), len = v.getUint32(i + 4, true);
    if (id === 'fmt ') { fmt = v.getUint16(i + 8, true); ch = v.getUint16(i + 10, true); sr = v.getUint32(i + 12, true); bits = v.getUint16(i + 22, true);
      if (fmt === 0xfffe) fmt = v.getUint16(i + 32, true); }
    if (id === 'data') { data = [i + 8, Math.min(len, b.length - i - 8)]; break; }
    i += 8 + len + (len & 1);
  }
  if (!data) throw new Error('no audio data');
  const bps = bits / 8, frames = Math.floor(data[1] / (bps * ch)), out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let acc = 0;
    for (let c = 0; c < ch; c++) {
      const o = data[0] + (f * ch + c) * bps;
      acc += fmt === 3 ? v.getFloat32(o, true) : bits === 16 ? v.getInt16(o, true) / 32768
        : bits === 24 ? (((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) << 8) >> 8) / 8388608 : v.getInt32(o, true) / 2147483648;
    }
    out[f] = acc / ch;
  }
  return { data: out, sr };
}

// ---------- boot ----------
buildAddGrid();
try { const s = JSON.parse(store.get('tl.chain2') || 'null'); if (Array.isArray(s)) steps = s.filter(x => OPS[x.op]); } catch {}
if (!steps.length) steps = [newStep('repeat'), newStep('partikkel'), newStep('lisa')];
steps.slice(0, -1).forEach(x => closed.add(x));
const f = store.get('tl.fft'); if (f) $('fft').value = f;
changed();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
