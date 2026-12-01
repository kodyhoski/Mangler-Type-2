// worker.js — runs the chain off the main thread.
// Every engine (CDP, Csound, ChucK) is a WASI command-line program run through tinywasi
// on one shared in-memory filesystem, so steps can hand files to each other.
import { MemFS, runWasi } from './tinywasi.js';
import { OPS } from './ops.js';

const FILES = { distort: 'distort', pvoc: 'pvoc', blur: 'blur', stretch: 'stretch', csound: 'csound', chuck: 'chuck' };
const mods = {};
async function need(names) {
  await Promise.all(names.map(async n => {
    if (mods[n]) return;
    const res = await fetch(`wasm/${FILES[n]}.wasm`);
    if (!res.ok) throw new Error(`Couldn't load wasm/${FILES[n]}.wasm`);
    mods[n] = await WebAssembly.compile(await res.arrayBuffer());
  }));
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') { await need(['distort', 'pvoc', 'blur', 'stretch']); postMessage({ type: 'ready' }); return; }
    if (data.type === 'render') {
      const want = new Set();
      for (const s of data.steps) {
        const op = OPS[s.op];
        if (op.engine === 'cdp') ['distort', 'pvoc', 'blur', 'stretch'].forEach(n => want.add(n)); else want.add(op.engine);
      }
      if ([...want].some(n => !mods[n])) postMessage({ type: 'progress', step: 0, total: data.steps.length, label: 'Loading engines' });
      await need([...want]);
      render(data);
    }
  } catch (e) { postMessage({ type: 'error', message: String(e && e.message || e) }); }
};

function wavInfo(b) { // { sr, dur } from a WAV header
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 12, sr = 0, ba = 0;
  while (i + 8 <= b.length) {
    const id = String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]), len = v.getUint32(i + 4, true);
    if (id === 'fmt ') { sr = v.getUint32(i + 12, true); ba = v.getUint16(i + 20, true); }
    if (id === 'data') return { sr, dur: Math.min(len, b.length - i - 8) / (ba * sr) };
    i += 8 + len + (len & 1);
  }
  return { sr, dur: 0 };
}

function render({ wav, wavB, steps, fft }) {
  const fs = new MemFS();
  fs.write('in0.wav', new Uint8Array(wav));
  if (wavB) fs.write('b.wav', new Uint8Array(wavB));
  const srcInfo = wavInfo(fs.read('in0.wav'));
  const bInfo = wavB ? wavInfo(fs.read('b.wav')) : null;
  let cur = 'in0.wav', dom = 'wav', n = 0, dur = srcInfo.dur, log = '';

  const run = (label, argv) => {
    let out = '';
    const code = runWasi(mods[argv[0]], fs, argv.map(String), t => { out += t; });
    log += `$ ${argv.join(' ')}\n`;
    if (code !== 0) throw new Error(`${label} failed.\n${cleanLog(out)}`);
    return out;
  };
  const toAna = () => { const o = `s${++n}.ana`; run('Analysis', ['pvoc', 'anal', '1', cur, o, '-c' + fft]); fs.remove(cur); cur = o; dom = 'ana'; };
  const toWav = () => { const o = `s${++n}.wav`; run('Resynthesis', ['pvoc', 'synth', cur, o]); fs.remove(cur); cur = o; dom = 'wav'; };
  const realDur = () => { const i = wavInfo(fs.read(cur)); return i.dur || dur; };

  steps.forEach((s, idx) => {
    const op = OPS[s.op];
    postMessage({ type: 'progress', step: idx, total: steps.length, label: `${op.lang} ${op.label}` });
    if (op.needsB && !wavB) throw new Error(`${op.label} needs Sound B. Load one in the Source section.`);
    if (op.domain === 'ana' && dom === 'wav') toAna();
    if (op.domain === 'wav' && dom === 'ana') toWav();

    if (op.engine === 'cdp') {
      // numbers, or breakpoint files for glides
      const p = { avg: {} };
      for (const d of op.params) {
        const a = s.p[d.k], b = s.p[d.k + '2'];
        if (d.type === 'text') { p[d.k] = a; continue; }
        if (b != null && b !== a) {
          const f = `bp${++n}.txt`;
          fs.write(f, new TextEncoder().encode(`0 ${a}\n${Math.max(dur, 0.01).toFixed(4)} ${b}\n`));
          p[d.k] = f; p.avg[d.k] = (a + b) / 2;
        } else { p[d.k] = a; p.avg[d.k] = a; }
      }
      const o = `s${++n}.${op.domain === 'ana' ? 'ana' : 'wav'}`;
      run(op.label, op.args(cur, o, p));
      fs.remove(cur); cur = o;
      dur = op.dur ? op.dur(dur, p) : dur;
      if (dom === 'wav') dur = realDur();
      return;
    }

    // Csound / ChucK: the current sound is always "in.wav", the result "out.wav"
    dur = realDur();
    const ctx = { sr: srcInfo.sr, dur, hasB: !!wavB, durB: bInfo ? bInfo.dur : 0 };
    const job = op.build(s.p, ctx);
    fs.files.set('in.wav', fs.files.get(cur));
    if (cur !== 'in.wav') fs.remove(cur);
    for (const [name, text] of Object.entries(job.files)) fs.write(name, new TextEncoder().encode(text));
    fs.remove('out.wav');
    const out = run(`${op.lang} ${op.label}`, job.argv);
    if (!fs.has('out.wav')) throw new Error(`${op.label} produced no sound.\n${cleanLog(out)}`);
    const o = `s${++n}.wav`;
    fs.files.set(o, fs.files.get('out.wav')); fs.remove('out.wav'); fs.remove('in.wav');
    cur = o; dur = realDur();
  });
  if (dom === 'ana') toWav();
  postMessage({ type: 'progress', step: steps.length, total: steps.length, label: 'Finishing' });
  const out = fs.read(cur).slice();
  postMessage({ type: 'done', wav: out.buffer, log }, [out.buffer]);
}

function cleanLog(t) {
  return t.split('\n').filter(l => l.trim() && !/^\s*\d+ min/.test(l) && !/^B\s+\d/.test(l)).slice(-8).join('\n');
}
